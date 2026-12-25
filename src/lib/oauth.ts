import { createHash, timingSafeEqual } from "node:crypto";

export const OAUTH_STATE_COOKIE = "oauth_state";
/** PKCE secret: proves that the browser redeeming the code is the one that started. */
export const OAUTH_VERIFIER_COOKIE = "oauth_verifier";
/** Must come back inside the ID token, so a token from another sign-in is refused. */
export const OAUTH_NONCE_COOKIE = "oauth_nonce";
export const OAUTH_COOKIES = [OAUTH_STATE_COOKIE, OAUTH_VERIFIER_COOKIE, OAUTH_NONCE_COOKIE];

/** The PKCE `S256` challenge for a verifier; Cognito supports no other method. */
export function pkceChallenge(verifier: string): string {
  return createHash("sha256").update(verifier).digest("base64url");
}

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
