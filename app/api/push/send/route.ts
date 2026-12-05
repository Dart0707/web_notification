import { timingSafeEqual } from "node:crypto";
import { sendNotification, setVapidDetails } from "web-push";
import {
  getPushErrorStatus,
  getRedis,
  getVapidConfiguration,
  isPushSubscription,
  removeSubscription,
  subscriptionSet,
} from "@/lib/push";

type PushPayload = {
  title: string;
  body: string;
  url: string;
};

function isAuthorized(request: Request): boolean {
  const apiKey = process.env.PUSH_API_KEY;
  const authorization = request.headers.get("authorization");

  if (!apiKey || !authorization) {
    return false;
  }

  const expected = Buffer.from(`Bearer ${apiKey}`);
  const received = Buffer.from(authorization);

  return (
    expected.length === received.length && timingSafeEqual(expected, received)
  );
}

function getPushPayload(value: unknown): PushPayload | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }

  const payload = value as Partial<PushPayload>;
  const title = payload.title ?? "Push Lab";
  const body = payload.body ?? "A notification from your web push API.";
  const url = payload.url ?? "/";

  if (
    typeof title !== "string" ||
    title.length < 1 ||
    title.length > 100 ||
    typeof body !== "string" ||
    body.length < 1 ||
    body.length > 300 ||
    typeof url !== "string" ||
    !url.startsWith("/") ||
    url.startsWith("//") ||
    url.length > 500
  ) {
    return null;
  }

  return { title, body, url };
}

export async function POST(request: Request) {
  if (!process.env.PUSH_API_KEY) {
    return Response.json(
      { error: "Set PUSH_API_KEY before using the send endpoint." },
      { status: 503 },
    );
  }

  if (!isAuthorized(request)) {
    return Response.json({ error: "Unauthorized." }, { status: 401 });
  }

  const configuration = getVapidConfiguration();
  const redis = getRedis();

  if (!configuration || !redis) {
    return Response.json(
      {
        error:
          "Push is not fully configured. Check the VAPID variables and valid Upstash REST URL and token.",
      },
      { status: 503 },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json(
      { error: "Request body must be valid JSON." },
      { status: 400 },
    );
  }

  const payload = getPushPayload(body);
  if (!payload) {
    return Response.json(
      {
        error:
          "Provide a title (1–100 characters), body (1–300 characters), and same-site path starting with /.",
      },
      { status: 400 },
    );
  }

  setVapidDetails(
    configuration.subject,
    configuration.publicKey,
    configuration.privateKey,
  );

  let savedSubscriptions: string[];
  try {
    savedSubscriptions = await redis.smembers<string[]>(subscriptionSet);
  } catch {
    console.error("Could not read saved push subscriptions from Redis.");
    return Response.json(
      { error: "Could not read saved subscriptions." },
      { status: 502 },
    );
  }

  if (savedSubscriptions.length === 0) {
    return Response.json(
      {
        error:
          "No devices are subscribed yet. Enable notifications in the app first.",
      },
      { status: 404 },
    );
  }

  let sent = 0;
  let expired = 0;
  let failed = 0;
  const failureStatusCodes: Array<number | null> = [];

  await Promise.all(
    savedSubscriptions.map(async (serialized) => {
      let subscription: unknown;
      try {
        subscription = JSON.parse(serialized);
      } catch {
        await removeSubscription(redis, serialized);
        failed += 1;
        return;
      }

      if (!isPushSubscription(subscription)) {
        await removeSubscription(redis, serialized);
        failed += 1;
        return;
      }

      try {
        await sendNotification(subscription, JSON.stringify(payload));
        sent += 1;
      } catch (error) {
        const statusCode = getPushErrorStatus(error);
        if (statusCode === 404 || statusCode === 410) {
          const removed = await removeSubscription(redis, serialized);
          if (!removed) {
            failed += 1;
            return;
          }

          expired += 1;
          return;
        }

        console.error("Push delivery failed.", statusCode);
        failureStatusCodes.push(statusCode ?? null);
        failed += 1;
      }
    }),
  );

  if (failed > 0) {
    return Response.json(
      {
        error: "Some notifications could not be sent.",
        sent,
        expired,
        failed,
        failureStatusCodes,
      },
      { status: 502 },
    );
  }

  return Response.json({ sent, expired });
}
