import { COGNITO_CONFIG } from "@/lib/aws/cognito";
import { ApiError, ErrorCodes, withErrorHandler } from "@/lib/errors";
import {
  getAppOrigin,
  OAUTH_NONCE_COOKIE,
  OAUTH_STATE_COOKIE,
  OAUTH_VERIFIER_COOKIE,
  pkceChallenge,
} from "@/lib/oauth";
import { randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";

/** Start the Cognito sign-in: store one-time random values, then redirect to the Hosted UI. */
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

  const [state, verifier, nonce] = Array.from({ length: 3 }, () =>
    randomBytes(32).toString("base64url")
  );

  const loginUrl = new URL(`https://${domain}/login`);
  loginUrl.search = new URLSearchParams({
    client_id: clientId,
    response_type: "code",
    scope: "openid email profile",
    redirect_uri: `${origin}/api/auth/callback`,
    state,
    nonce,
    code_challenge: pkceChallenge(verifier),
    code_challenge_method: "S256",
  }).toString();

  const response = NextResponse.redirect(loginUrl);
  for (const [name, value] of [
    [OAUTH_STATE_COOKIE, state],
    [OAUTH_VERIFIER_COOKIE, verifier],
    [OAUTH_NONCE_COOKIE, nonce],
  ]) {
    response.cookies.set(name, value, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      // Lax, not Strict: the callback is a cross-site top-level navigation.
      sameSite: "lax",
      path: "/api/auth",
      maxAge: 10 * 60,
    });
  }
  return response;
});
