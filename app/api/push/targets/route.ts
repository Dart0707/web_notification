import {
  getRedis,
  getSubscriptionTargetId,
  isPushApiAuthorized,
  isPushSubscription,
  subscriptionSet,
} from "@/lib/push";

export async function GET(request: Request) {
  if (!process.env.PUSH_API_KEY) {
    return Response.json(
      { error: "Set PUSH_API_KEY before listing subscribed devices." },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  if (!isPushApiAuthorized(request)) {
    return Response.json(
      { error: "Unauthorized." },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }

  const redis = getRedis();
  if (!redis) {
    return Response.json(
      {
        error:
          "Push is not fully configured. Check the valid Upstash REST URL and token.",
      },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  let savedSubscriptions: string[];
  try {
    savedSubscriptions = await redis.smembers<string[]>(subscriptionSet);
  } catch {
    console.error("Could not read saved push subscriptions from Redis.");
    return Response.json(
      { error: "Could not read saved subscriptions." },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
  }

  const targets = new Map<string, { id: string; label: string }>();

  for (const serialized of savedSubscriptions) {
    try {
      const subscription: unknown = JSON.parse(serialized);
      if (isPushSubscription(subscription)) {
        const id = getSubscriptionTargetId(subscription.endpoint);
        targets.set(id, { id, label: `Device ending ${id.slice(0, 6)}` });
      }
    } catch {
      continue;
    }
  }

  return Response.json(
    {
      targets: [...targets.values()].sort((left, right) =>
        left.label.localeCompare(right.label),
      ),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
