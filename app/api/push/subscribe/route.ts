import { sendNotification, setVapidDetails } from "web-push";
import {
  getPushErrorStatus,
  getRedis,
  getVapidConfiguration,
  isPushSubscription,
  removeSubscription,
  subscriptionSet,
} from "@/lib/push";

function isSameOriginRequest(request: Request): boolean {
  const origin = request.headers.get("origin");

  if (!origin) {
    return false;
  }

  try {
    return new URL(origin).origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return Response.json(
      { error: "Requests must come from this site." },
      { status: 403 },
    );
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

  let subscription: unknown;
  try {
    subscription = await request.json();
  } catch {
    return Response.json(
      { error: "Request body must be valid JSON." },
      { status: 400 },
    );
  }

  if (!isPushSubscription(subscription)) {
    return Response.json(
      { error: "A valid HTTPS push subscription is required." },
      { status: 400 },
    );
  }

  setVapidDetails(
    configuration.subject,
    configuration.publicKey,
    configuration.privateKey,
  );

  const serializedSubscription = JSON.stringify(subscription);
  try {
    await redis.sadd(subscriptionSet, serializedSubscription);
  } catch {
    console.error("Could not save push subscription to Redis.");
    return Response.json(
      { error: "Could not save this device subscription." },
      { status: 502 },
    );
  }

  try {
    await sendNotification(
      subscription,
      JSON.stringify({
        title: "Push Lab",
        body: "It works — this device can receive notifications, even when the app is closed.",
        url: "/",
      }),
    );
  } catch (error) {
    const statusCode = getPushErrorStatus(error);

    if (statusCode === 404 || statusCode === 410) {
      const removed = await removeSubscription(redis, serializedSubscription);
      if (!removed) {
        return Response.json(
          {
            error:
              "This push subscription expired and could not be removed from storage.",
          },
          { status: 502 },
        );
      }

      return Response.json(
        {
          error:
            "This push subscription has expired. Enable notifications again.",
        },
        { status: 410 },
      );
    }

    console.error("Could not send initial push notification.", statusCode);
    return Response.json(
      {
        error:
          "This device was subscribed, but its test notification could not be sent.",
      },
      { status: 502 },
    );
  }

  return Response.json({
    message:
      "You’re subscribed. A test notification has been sent to this device.",
  });
}
