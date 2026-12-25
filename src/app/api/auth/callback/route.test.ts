// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { NextResponse } from "next/server";

const { exchangeMock, verifyIdTokenMock } = vi.hoisted(() => ({
  exchangeMock: vi.fn(),
  verifyIdTokenMock: vi.fn(),
}));

// The real hash is tested in src/lib/oauth.test.ts.
vi.mock("@/lib/oauth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/oauth")>()),
  pkceChallenge: (verifier: string) => `challenge-of-${verifier}`,
}));
vi.mock("@/lib/aws/cognito", () => ({
  COGNITO_CONFIG: { domain: "auth.example.com", clientId: "test-client" },
  exchangeCodeForTokens: exchangeMock,
  verifyIdToken: verifyIdTokenMock,
}));

import { GET as callback } from "./route";
import { GET as login } from "../login/route";

const SIGN_IN_COOKIES = "oauth_state=s1; oauth_verifier=v1; oauth_nonce=n1";

function makeRequest(path: string, headers: Record<string, string> = {}): NextRequest {
  return new NextRequest(`http://localhost:3000${path}`, {
    headers: { host: "localhost:3000", ...headers },
  });
}

function locationOf(response: Response): URL {
  return new URL(response.headers.get("location")!);
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  exchangeMock.mockResolvedValue({
    access_token: "access",
    id_token: "id",
    refresh_token: "refresh",
    expires_in: 3600,
  });
});

describe("GET /api/auth/login", () => {
  it("should send the same state to Cognito and to an httpOnly cookie", async () => {
    const response = await login(makeRequest("/api/auth/login"));
    const location = locationOf(response);
    const state = location.searchParams.get("state")!;

    expect(location.origin).toBe("https://auth.example.com");
    expect(state.length).toBeGreaterThanOrEqual(43);
    expect(response.headers.get("set-cookie")).toContain(`oauth_state=${state}`);
    expect(response.headers.get("set-cookie")).toMatch(/HttpOnly/i);
    expect(location.searchParams.get("redirect_uri")).toBe(
      "http://localhost:3000/api/auth/callback"
    );
  });

  it.each(["asakurayuta.dev", "www.asakurayuta.dev", "main.d2v4laatjpx2hq.amplifyapp.com"])(
    "should send users on %s back to the same host",
    async (host) => {
      const response = await login(makeRequest("/api/auth/login", { "x-forwarded-host": host }));
      expect(locationOf(response).searchParams.get("redirect_uri")).toBe(
        `https://${host}/api/auth/callback`
      );
    }
  );

  it.each(["evil.example.com", "localhost:3001", "constructor"])(
    "should refuse to start sign-in on unregistered host %s",
    async (host) => {
      const response = await login(makeRequest("/api/auth/login", { "x-forwarded-host": host }));
      expect(response.status).toBe(400);
      expect(response.headers.get("location")).toBeNull();
    }
  );
});

describe("PKCE and nonce", () => {
  it("should send the challenge for the stored verifier, and the nonce, to Cognito", async () => {
    const response = (await login(makeRequest("/api/auth/login"))) as NextResponse;
    const params = locationOf(response).searchParams;
    const verifier = response.cookies.get("oauth_verifier")!.value;
    expect(params.get("code_challenge_method")).toBe("S256");
    expect(params.get("code_challenge")).toBe(`challenge-of-${verifier}`);
    expect(params.get("nonce")).toBe(response.cookies.get("oauth_nonce")!.value);
  });
});

describe("GET /api/auth/callback", () => {
  it("should set session cookies and clear the state when the state matches", async () => {
    const response = await callback(
      makeRequest("/api/auth/callback?code=abc&state=s1", { cookie: SIGN_IN_COOKIES })
    );
    expect(locationOf(response).pathname).toBe("/admin");
    const setCookie = response.headers.get("set-cookie")!;
    expect(setCookie).toContain("access_token=access");
    expect(setCookie).not.toContain("id_token");
    expect(setCookie).toMatch(/oauth_verifier=; Path=\/api\/auth;[^,]*Max-Age=0/);
    expect(setCookie).toMatch(/oauth_nonce=; Path=\/api\/auth;[^,]*Max-Age=0/);
    expect(exchangeMock).toHaveBeenCalledWith(
      "abc",
      "http://localhost:3000/api/auth/callback",
      "v1"
    );
    expect(verifyIdTokenMock).toHaveBeenCalledWith("id", "n1");
    expect(setCookie).toMatch(/oauth_state=; Path=\/api\/auth;[^,]*Max-Age=0/);
  });

  it.each([
    ["the state is missing", "/api/auth/callback?code=abc", SIGN_IN_COOKIES],
    ["the cookie is missing", "/api/auth/callback?code=abc&state=s1", ""],
    ["the state differs", "/api/auth/callback?code=abc&state=s2", SIGN_IN_COOKIES],
  ])("should not exchange the code when %s", async (_case, path, cookie) => {
    const response = await callback(makeRequest(path, { cookie }));
    expect(locationOf(response).searchParams.get("error")).toBe("auth_failed");
    expect(exchangeMock).not.toHaveBeenCalled();
    expect(response.headers.get("set-cookie")).not.toContain("access_token");
  });

  it("should not set session cookies when the ID token is rejected", async () => {
    verifyIdTokenMock.mockRejectedValueOnce(new Error("bad token"));
    const response = await callback(
      makeRequest("/api/auth/callback?code=abc&state=s1", { cookie: SIGN_IN_COOKIES })
    );
    expect(locationOf(response).searchParams.get("error")).toBe("auth_failed");
    expect(response.headers.get("set-cookie")).not.toContain("access_token");
  });

  it("should log why sign-in failed without logging the code", async () => {
    exchangeMock.mockRejectedValueOnce(new Error("Token exchange failed"));
    await callback(
      makeRequest("/api/auth/callback?code=secret-code&state=s1", { cookie: SIGN_IN_COOKIES })
    );
    const logged = JSON.stringify(vi.mocked(console.error).mock.calls);
    expect(logged).toContain("Token exchange failed");
    expect(logged).not.toContain("secret-code");
  });

  it("should redirect to the canonical origin when the host is forged", async () => {
    const response = await callback(
      makeRequest("/api/auth/callback?error=denied", { "x-forwarded-host": "evil.example.com" })
    );
    expect(locationOf(response).origin).toBe("https://asakurayuta.dev");
  });

  it.each(["oauth_state=s1; oauth_nonce=n1", "oauth_state=s1; oauth_verifier=v1"])(
    "should not exchange the code with only %s",
    async (cookie) => {
      const response = await callback(
        makeRequest("/api/auth/callback?code=abc&state=s1", { cookie })
      );
      expect(locationOf(response).searchParams.get("error")).toBe("auth_failed");
      expect(exchangeMock).not.toHaveBeenCalled();
    }
  );

  it("should not pass provider error text on to the login page", async () => {
    const text = encodeURIComponent("Call 555-0100 to unlock&redirect=//evil.com");
    const response = await callback(makeRequest(`/api/auth/callback?error=${text}`));
    expect(locationOf(response).search).toBe("?error=auth_failed");
  });
});
