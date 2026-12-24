import { timingSafeEqual } from "node:crypto";

export const OAUTH_STATE_COOKIE = "oauth_state";

/** Used when the request host is not one we recognise. */
export const DEFAULT_ORIGIN = "https://asakurayuta.dev";

/**
 * Hosts registered as Cognito callback URLs. Keep in sync with the app client.
 * localhost is listed in every environment so `npm start` can sign in too.
 */
const ORIGIN_BY_HOST: Record<string, string> = {
  "asakurayuta.dev": DEFAULT_ORIGIN,
  "www.asakurayuta.dev": "https://www.asakurayuta.dev",
  "main.d2v4laatjpx2hq.amplifyapp.com": "https://main.d2v4laatjpx2hq.amplifyapp.com",
  "localhost:3000": "http://localhost:3000",
};

/**
 * Resolve the public origin for OAuth redirects, or null for an unknown host.
 * The host headers only select from a fixed list, so a forged header cannot
 * steer a redirect elsewhere.
 */
export function getAppOrigin(request: Request): string | null {
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? "";
  return Object.hasOwn(ORIGIN_BY_HOST, host) ? ORIGIN_BY_HOST[host] : null;
}

/** Constant-time comparison of the returned state with the one stored in the cookie. */
export function isValidState(received: string | null, expected: string | undefined): boolean {
  if (!received || !expected) return false;
  const a = Buffer.from(received);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
