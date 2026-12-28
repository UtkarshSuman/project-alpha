// ============================================================================
// FEATURE: Per-plan rate limiting for the public chat API
//
// Uses Upstash Redis (works from Edge runtime, unlike a normal Postgres call)
// so we can reject abusive/over-quota requests in ~5ms before they ever touch
// the database or an LLM call (which is where your real costs are).
//
// Sliding window per API key, with limits that scale by the org's plan.
// ============================================================================

import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";
import { Plan } from "@prisma/client";

const redisUrl = process.env.UPSTASH_REDIS_REST_URL;
const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN;
const redis =
  redisUrl && redisToken
    ? new Redis({
        url: redisUrl,
        token: redisToken,
      })
    : null;

// Requests per minute, per plan tier
const PLAN_LIMITS: Record<Plan, number> = {
  FREE: 10,
  STARTER: 60,
  PRO: 300,
  SCALE: 1500,
};

const limiters = new Map<Plan, Ratelimit>();

function getLimiter(plan: Plan) {
  if (!redis) return null;
  if (!limiters.has(plan)) {
    limiters.set(
      plan,
      new Ratelimit({
        redis,
        limiter: Ratelimit.slidingWindow(PLAN_LIMITS[plan], "60 s"),
        prefix: `ratelimit:${plan}`,
      })
    );
  }
  return limiters.get(plan)!;
}

export async function checkRateLimit(apiKeyId: string, plan: Plan) {
  const limiter = getLimiter(plan);
  if (!limiter) {
    console.warn("[rate-limit] Upstash Redis not configured; failing open.");
    return {
      allowed: true,
      remaining: PLAN_LIMITS[plan],
      resetAt: 0,
    };
  }

  try {
    const result = await limiter.limit(apiKeyId);
    if (result.reason === "timeout") {
      console.warn(`[rate-limit] Upstash Redis timed out for key ${apiKeyId}; failing open.`);
    }
    return {
      allowed: result.success,
      remaining: result.remaining,
      resetAt: result.reset,
    };
  } catch (err) {
    console.warn(`[rate-limit] Upstash Redis error for key ${apiKeyId}; failing open:`, err);
    return {
      allowed: true,
      remaining: PLAN_LIMITS[plan],
      resetAt: 0,
    };
  }
}

/**
 * Monthly message quota check (separate from per-minute rate limiting).
 * Per-minute limiting stops abuse; this enforces the actual billing plan.
 */
export function isOverMonthlyQuota(messagesUsed: number, quota: number) {
  return messagesUsed >= quota;
}