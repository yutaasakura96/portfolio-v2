import { COGNITO_CONFIG, revokeToken } from "@/lib/aws/cognito";
import { withErrorHandler } from "@/lib/errors";
import { getAppOrigin } from "@/lib/oauth";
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

export const POST = withErrorHandler(async (request: NextRequest) => {
  try {
    const cookieStore = await cookies();
    const refreshToken = cookieStore.get("refresh_token")?.value;
    if (refreshToken) {
      await revokeToken(refreshToken);
    }
  } catch {
    // Non-fatal: proceed with cookie clearing even if revocation fails
  }

  const response = NextResponse.json({ data: { logoutUrl: getLogoutUrl(request) } });
  const isProduction = process.env.NODE_ENV === "production";

  response.cookies.set("access_token", "", {
    httpOnly: true,
    secure: isProduction,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });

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
