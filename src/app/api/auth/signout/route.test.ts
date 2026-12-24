// @vitest-environment node
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { revokeMock, cookieGet } = vi.hoisted(() => ({ revokeMock: vi.fn(), cookieGet: vi.fn() }));

vi.mock("@/lib/aws/cognito", () => ({
  COGNITO_CONFIG: { domain: "auth.example.com", clientId: "test-client" },
  revokeToken: revokeMock,
}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: cookieGet }) }));

import { POST } from "./route";

function signOut(host: string): Promise<Response> {
  const request = new NextRequest(`http://${host}/api/auth/signout`, {
    method: "POST",
    headers: { host },
  });
  return (POST as (request: NextRequest) => Promise<Response>)(request);
}

beforeEach(() => {
  vi.resetAllMocks();
  cookieGet.mockReturnValue({ value: "refresh" });
});

describe("POST /api/auth/signout", () => {
  it.each([
    ["localhost:3000", "http://localhost:3000"],
    ["asakurayuta.dev", "https://asakurayuta.dev"],
    ["www.asakurayuta.dev", "https://www.asakurayuta.dev"],
  ])("should return the Cognito logout URL for %s", async (host, origin) => {
    const { data } = await (await signOut(host)).json();
    const url = new URL(data.logoutUrl);
    expect(url.origin + url.pathname).toBe("https://auth.example.com/logout");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: "test-client",
      logout_uri: origin,
    });
  });

  it("should not build a logout URL for an unknown host", async () => {
    const { data } = await (await signOut("evil.example")).json();
    expect(data.logoutUrl).toBeNull();
  });

  it("should clear the session cookies even if token revocation fails", async () => {
    revokeMock.mockRejectedValue(new Error("offline"));
    const response = await signOut("localhost:3000");
    expect(response.status).toBe(200);
    expect(revokeMock).toHaveBeenCalledWith("refresh");
    const cookies = response.headers.getSetCookie();
    for (const name of ["access_token", "id_token", "refresh_token"]) {
      expect(cookies.find((c) => c.startsWith(`${name}=;`))).toMatch(/Max-Age=0/i);
    }
  });
});
