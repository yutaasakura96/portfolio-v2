import { prisma } from "@/lib/prisma-client";
import { verifyAccessToken } from "@/lib/aws/cognito";
import { ApiError, ErrorCodes } from "@/lib/errors";
import { isCrossSiteRequest } from "@/lib/request-origin";
import { cookies, headers } from "next/headers";
import { createHash } from "crypto";

export interface AuthUser {
  email: string;
  sub: string;
}

/** The session cookie, or undefined when another site started the request. */
async function getSessionToken(): Promise<string | undefined> {
  if (isCrossSiteRequest(await headers())) return undefined;
  return (await cookies()).get("access_token")?.value;
}

/** Keys older than this are refused, so a forgotten copy does not work forever. */
export const API_KEY_MAX_AGE_DAYS = 365;

/**
 * Verify the session cookie and return the user, or throw 401.
 * Used in API routes that require authentication.
 */
export async function requireAuth(): Promise<AuthUser> {
  const token = await getSessionToken();

  if (!token) {
    throw new ApiError("Not authenticated", 401, ErrorCodes.UNAUTHORIZED);
  }

  try {
    const payload = await verifyAccessToken(token);
    return {
      email: payload.email as string,
      sub: payload.sub as string,
    };
  } catch {
    throw new ApiError("Invalid or expired token", 401, ErrorCodes.UNAUTHORIZED);
  }
}

/**
 * Optional auth check — returns user or null. Does NOT throw.
 * Used in endpoints that behave differently for authenticated vs public requests.
 */
export async function optionalAuth(): Promise<AuthUser | null> {
  try {
    const token = await getSessionToken();
    if (!token) return null;
    const payload = await verifyAccessToken(token);
    return { email: payload.email as string, sub: payload.sub as string };
  } catch {
    return null;
  }
}

/**
 * Verify an API key from the Authorization: Bearer header.
 * Hashes the incoming key (SHA-256) and looks it up in the database.
 * Updates lastUsedAt fire-and-forget on success.
 * Used by non-browser clients (MCP server) that cannot use cookies.
 */
export async function requireApiKey(request: Request): Promise<AuthUser> {
  const authHeader = request.headers.get("Authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    throw new ApiError("API key required", 401, ErrorCodes.UNAUTHORIZED);
  }
  const rawKey = authHeader.slice(7).trim();
  if (!rawKey) {
    throw new ApiError("API key required", 401, ErrorCodes.UNAUTHORIZED);
  }
  const keyHash = createHash("sha256").update(rawKey).digest("hex");
  const apiKey = await prisma.apiKey.findUnique({ where: { keyHash } });
  if (!apiKey) {
    throw new ApiError("Invalid API key", 401, ErrorCodes.UNAUTHORIZED);
  }
  if (Date.now() - apiKey.createdAt.getTime() > API_KEY_MAX_AGE_DAYS * 24 * 60 * 60 * 1000) {
    throw new ApiError(
      "API key expired. Run `npm run mcp:setup` to create a new one.",
      401,
      ErrorCodes.UNAUTHORIZED
    );
  }
  prisma.apiKey
    .update({ where: { id: apiKey.id }, data: { lastUsedAt: new Date() } })
    .catch(() => {});
  return { email: "api-key", sub: `apikey:${apiKey.id}` };
}

/**
 * Try cookie auth first (browser sessions), fall back to API key auth
 * (MCP server and programmatic clients). Throws 401 if both fail.
 * Use in place of requireAuth() on routes the MCP server needs to access.
 */
export async function requireAuthOrApiKey(request: Request): Promise<AuthUser> {
  const cookieUser = await optionalAuth();
  if (cookieUser) return cookieUser;
  return requireApiKey(request);
}
