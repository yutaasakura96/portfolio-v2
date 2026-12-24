import { withErrorHandler } from "@/lib/errors";
import { exchangeCodeForTokens, verifyIdToken } from "@/lib/aws/cognito";
import { DEFAULT_ORIGIN, getAppOrigin, isValidState, OAUTH_STATE_COOKIE } from "@/lib/oauth";
import { NextRequest, NextResponse } from "next/server";

export const GET = withErrorHandler(async (request: NextRequest) => {
  const baseUrl = getAppOrigin(request) ?? DEFAULT_ORIGIN;

  // The state cookie is single-use, so every outcome clears it.
  const redirectAndClearState = (location: URL) => {
    const response = NextResponse.redirect(location);
    response.cookies.set(OAUTH_STATE_COOKIE, "", { path: "/api/auth", maxAge: 0 });
    return response;
  };
  const failWith = (reason: string) => {
    const loginUrl = new URL("/admin/login", baseUrl);
    loginUrl.searchParams.set("error", reason);
    return redirectAndClearState(loginUrl);
  };

  const searchParams = request.nextUrl.searchParams;
  const code = searchParams.get("code");
  const error = searchParams.get("error");

  if (error) {
    return failWith(error);
  }

  if (!code) {
    return failWith("no_code");
  }

  // Reject callbacks this browser did not start (login CSRF).
  const expectedState = request.cookies.get(OAUTH_STATE_COOKIE)?.value;
  if (!isValidState(searchParams.get("state"), expectedState)) {
    console.error("OAuth callback rejected: state missing or mismatched");
    return failWith("auth_failed");
  }

  try {
    const redirectUri = `${baseUrl}/api/auth/callback`;
    const tokens = await exchangeCodeForTokens(code, redirectUri);
    await verifyIdToken(tokens.id_token);

    const response = redirectAndClearState(new URL("/admin", baseUrl));
    const isProduction = process.env.NODE_ENV === "production";

    response.cookies.set("access_token", tokens.access_token, {
      httpOnly: true,
      secure: isProduction,
      sameSite: "lax",
      path: "/",
      maxAge: tokens.expires_in,
    });

    response.cookies.set("id_token", tokens.id_token, {
      httpOnly: true,
      secure: isProduction,
      sameSite: "lax",
      path: "/",
      maxAge: tokens.expires_in,
    });

    response.cookies.set("refresh_token", tokens.refresh_token, {
      httpOnly: true,
      secure: isProduction,
      sameSite: "lax",
      path: "/api/auth",
      maxAge: 30 * 24 * 60 * 60,
    });

    return response;
  } catch (error) {
    // Message only: never log the code or the tokens.
    console.error(
      "OAuth callback failed:",
      error instanceof Error ? error.message : "unknown error"
    );
    return failWith("auth_failed");
  }
});
