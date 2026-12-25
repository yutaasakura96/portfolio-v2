import { COGNITO_CONFIG, revokeToken } from "@/lib/aws/cognito";
import { ApiError, ErrorCodes, withErrorHandler } from "@/lib/errors";
import { getAppOrigin } from "@/lib/oauth";
import { isCrossSiteRequest } from "@/lib/request-origin";
import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";

/**
 * Cognito keeps its own browser session, so clearing our cookies alone lets the next
 * person sign back in without a password. The browser must visit this URL to end it.
 */
function getLogoutUrl(request: NextRequest): string | null {
  const { domain, clientId } = COGNITO_CONFIG;
  const origin = getAppOrigin(request);
  if (!domain || !clientId || !origin) return null;

  const url = new URL(`https://${domain}/logout`);
  // logout_uri must exactly match an allowed sign-out URL on the app client.
  url.search = new URLSearchParams({ client_id: clientId, logout_uri: origin }).toString();
  return url.toString();
}

/** Revoke the refresh token, trying twice. Sign-out continues here even if both fail. */
async function revokeSession(refreshToken: string): Promise<void> {
  try {
    await revokeToken(refreshToken).catch(() => revokeToken(refreshToken));
  } catch (error) {
    // Message only: never log the token.
    console.error(
      "Sign-out could not revoke the refresh token:",
      error instanceof Error ? error.message : "unknown error"
    );
  }
}

export const POST = withErrorHandler(async (request: NextRequest) => {
  if (isCrossSiteRequest(request.headers)) {
    throw new ApiError("Cross-site request refused", 403, ErrorCodes.FORBIDDEN);
  }

  const refreshToken = (await cookies()).get("refresh_token")?.value;
  if (refreshToken) await revokeSession(refreshToken);

  const response = NextResponse.json({ data: { logoutUrl: getLogoutUrl(request) } });
  const isProduction = process.env.NODE_ENV === "production";

  response.cookies.set("access_token", "", {
    httpOnly: true,
    secure: isProduction,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });

  // No longer set; clears the copy left by a sign-in before this was changed.
  response.cookies.set("id_token", "", {
    httpOnly: true,
    secure: isProduction,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });

  response.cookies.set("refresh_token", "", {
    httpOnly: true,
    secure: isProduction,
    sameSite: "lax",
    path: "/api/auth",
    maxAge: 0,
  });

  return response;
});
