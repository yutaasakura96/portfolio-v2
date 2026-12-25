import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";
import { isIP } from "node:net";

/**
 * Cache `Ratelimit` instances per (limit, windowMs) tuple. The class is
 * intended to be constructed once and reused; constructing one per call
 * defeats its internal caching of the Lua script + Redis client.
 */
const limiterCache = new Map<string, Ratelimit>();

function getLimiter(limit: number, windowMs: number): Ratelimit {
  const cacheKey = `${limit}:${windowMs}`;
  const cached = limiterCache.get(cacheKey);
  if (cached) return cached;

  // Read env vars lazily — module-top reads break test/build environments
  // where these are not set.
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) {
    throw new Error(
      "UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN must be set to use rateLimit()"
    );
  }

  const windowSeconds = Math.max(1, Math.floor(windowMs / 1000));
  const limiter = new Ratelimit({
    redis: new Redis({ url, token }),
    limiter: Ratelimit.slidingWindow(limit, `${windowSeconds} s`),
    analytics: false,
    prefix: "rl",
  });

  limiterCache.set(cacheKey, limiter);
  return limiter;
}

export async function rateLimit(
  key: string,
  limit: number,
  windowMs: number
): Promise<{ success: boolean; remaining: number; resetTime: number }> {
  try {
    const limiter = getLimiter(limit, windowMs);
    const result = await limiter.limit(key);
    // The library reports success when Redis does not answer in time.
    if (result.reason === "timeout") throw new Error("Upstash rate limit check timed out");
    return {
      success: result.success,
      remaining: result.remaining,
      resetTime: result.reset,
    };
  } catch (error) {
    console.error("rateLimit: Upstash error, failing closed", error);
    return { success: false, remaining: 0, resetTime: Date.now() + windowMs };
  }
}

/**
 * Get the client IP for rate limiting.
 *
 * CloudFront (which fronts Amplify) APPENDS the connecting address to any
 * X-Forwarded-For the client sent, so only the last entry is trustworthy.
 * Every earlier entry is client-controlled: reading the first one would let a
 * caller pick a fresh rate-limit bucket on each request.
 *
 * An IPv6 address is reduced to its /64 network: one subscriber owns all of it and
 * could otherwise use a new address for every request.
 */
export function getClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  const lastHop = forwarded?.split(",").at(-1)?.trim();
  return lastHop ? groupAddress(lastHop) : "127.0.0.1";
}

function groupAddress(address: string): string {
  if (isIP(address) !== 6) return address;
  const mapped = address.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
  if (mapped) return mapped[1];
  const [head, tail] = address.split("%")[0].split("::");
  const left = head ? head.split(":") : [];
  // An embedded IPv4 address fills the last two of the eight groups.
  const right = (tail ? tail.split(":") : []).flatMap((g) => (g.includes(".") ? ["0", "0"] : [g]));
  const groups =
    tail === undefined
      ? left
      : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right];
  return `${groups
    .slice(0, 4)
    .map((g) => parseInt(g, 16).toString(16))
    .join(":")}::/64`;
}
