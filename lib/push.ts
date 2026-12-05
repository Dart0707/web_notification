import { createHash, timingSafeEqual } from "node:crypto";
import { Redis } from "@upstash/redis";

export type PushSubscriptionInput = {
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
};

export type VapidConfiguration = {
  publicKey: string;
  privateKey: string;
  subject: string;
};

export const subscriptionSet = "push:subscriptions";

export function isPushApiAuthorized(request: Request): boolean {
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

export function getSubscriptionTargetId(endpoint: string): string {
  return createHash("sha256").update(endpoint).digest("hex");
}

export function isPushSubscription(
  value: unknown,
): value is PushSubscriptionInput {
  if (typeof value !== "object" || value === null) {
    return false;
  }

  const subscription = value as Partial<PushSubscriptionInput>;

  if (
    typeof subscription.endpoint !== "string" ||
    typeof subscription.keys !== "object" ||
    subscription.keys === null
  ) {
    return false;
  }

  try {
    return (
      new URL(subscription.endpoint).protocol === "https:" &&
      typeof subscription.keys.p256dh === "string" &&
      subscription.keys.p256dh.length > 0 &&
      typeof subscription.keys.auth === "string" &&
      subscription.keys.auth.length > 0
    );
  } catch {
    return false;
  }
}

export function getPushErrorStatus(error: unknown): number | undefined {
  if (
    typeof error === "object" &&
    error !== null &&
    "statusCode" in error &&
    typeof error.statusCode === "number"
  ) {
    return error.statusCode;
  }

  return undefined;
}

export function getVapidConfiguration(): VapidConfiguration | null {
  const publicKey = process.env.VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT;

  if (!publicKey || !privateKey || !subject) {
    return null;
  }

  return { publicKey, privateKey, subject };
}

export function getRedis(): Redis | null {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;

  if (!url || !token) {
    return null;
  }

  try {
    const parsedUrl = new URL(url);
    if (parsedUrl.protocol !== "https:" || !parsedUrl.hostname) {
      console.error(
        "UPSTASH_REDIS_REST_URL must be the database REST URL starting with https://.",
      );
      return null;
    }

    return new Redis({ url, token, automaticDeserialization: false });
  } catch {
    console.error(
      "UPSTASH_REDIS_REST_URL is invalid. Use the database REST URL starting with https://.",
    );
    return null;
  }
}

export async function removeSubscription(
  redis: Redis,
  serializedSubscription: string,
): Promise<boolean> {
  try {
    await redis.srem(subscriptionSet, serializedSubscription);
    return true;
  } catch {
    console.error("Could not remove push subscription from Redis.");
    return false;
  }
}
