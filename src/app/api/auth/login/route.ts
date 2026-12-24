import { COGNITO_CONFIG } from "@/lib/aws/cognito";
import { ApiError, ErrorCodes, withErrorHandler } from "@/lib/errors";
import { getAppOrigin, OAUTH_STATE_COOKIE } from "@/lib/oauth";
import { randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";

/** Start the Cognito sign-in: store a random state value, then redirect to the Hosted UI. */
export const GET = withErrorHandler(async (request: NextRequest) => {
  const { domain, clientId } = COGNITO_CONFIG;
  if (!domain || !clientId) {
    throw new Error("COGNITO_DOMAIN and COGNITO_CLIENT_ID must be set to sign in");
  }

  const origin = getAppOrigin(request);
  if (!origin) {
    // Cognito would reject the callback anyway; say why instead of bouncing to production.
    throw new ApiError(
      "Sign-in is not available on this host. Use a host registered with Cognito, such as localhost:3000.",
      400,
      ErrorCodes.VALIDATION_ERROR
    );
  }

  const state = randomBytes(32).toString("base64url");

  const loginUrl = new URL(`https://${domain}/login`);
  loginUrl.search = new URLSearchParams({
    client_id: clientId,
    response_type: "code",
    scope: "openid email profile",
    redirect_uri: `${origin}/api/auth/callback`,
    state,
  }).toString();

  const response = NextResponse.redirect(loginUrl);
  response.cookies.set(OAUTH_STATE_COOKIE, state, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    // Lax, not Strict: the callback is a cross-site top-level navigation.
    sameSite: "lax",
    path: "/api/auth",
    maxAge: 10 * 60,
  });
  return response;
});
