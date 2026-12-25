// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { generateKeyPair, SignJWT } from "jose";

const { publicKey, privateKey } = await generateKeyPair("RS256");

// Real signature verification, with the JWKS network fetch replaced by a local key.
vi.mock("jose", async (importOriginal) => ({
  ...(await importOriginal<typeof import("jose")>()),
  createRemoteJWKSet: () => async () => publicKey,
}));

vi.stubEnv("COGNITO_REGION", "us-east-1");
vi.stubEnv("COGNITO_USER_POOL_ID", "us-east-1_TestPool");
vi.stubEnv("COGNITO_CLIENT_ID", "test-client");

const { COGNITO_CONFIG, COGNITO_ISSUER, verifyAccessToken, verifyIdToken } =
  await import("./cognito");

function sign(claims: Record<string, unknown>, issuer = COGNITO_ISSUER) {
  return new SignJWT({ sub: "admin-sub", ...claims })
    .setProtectedHeader({ alg: "RS256" })
    .setIssuer(issuer)
    .setExpirationTime("5m")
    .sign(privateKey);
}

const accessClaims = { token_use: "access", client_id: "test-client" };
const idClaims = {
  nonce: "n1",
  token_use: "id",
  aud: "test-client",
};

beforeEach(() => {
  vi.stubEnv("COGNITO_ADMIN_SUB", "");
});

afterEach(() => {
  vi.stubEnv("COGNITO_ADMIN_SUB", "");
});

describe("verifyAccessToken", () => {
  it("should accept an access token issued to this app client", async () => {
    await expect(verifyAccessToken(await sign(accessClaims))).resolves.toMatchObject({
      sub: "admin-sub",
    });
  });

  it("should reject a token from another app client", async () => {
    const token = await sign({ ...accessClaims, client_id: "other-client" });
    await expect(verifyAccessToken(token)).rejects.toThrow("app client");
  });

  it("should reject a token with no client_id", async () => {
    await expect(verifyAccessToken(await sign({ token_use: "access" }))).rejects.toThrow(
      "app client"
    );
  });

  it("should reject every token when COGNITO_CLIENT_ID is not configured", async () => {
    const original = COGNITO_CONFIG.clientId;
    COGNITO_CONFIG.clientId = undefined as unknown as string;
    try {
      await expect(verifyAccessToken(await sign({ token_use: "access" }))).rejects.toThrow(
        "app client"
      );
    } finally {
      COGNITO_CONFIG.clientId = original;
    }
  });

  it("should reject an ID token", async () => {
    await expect(verifyAccessToken(await sign(idClaims))).rejects.toThrow();
    const mixed = await sign({ ...idClaims, client_id: "test-client" });
    await expect(verifyAccessToken(mixed)).rejects.toThrow("access token");
  });

  it("should reject a token from another issuer", async () => {
    const token = await sign(accessClaims, "https://evil.example.com");
    await expect(verifyAccessToken(token)).rejects.toThrow();
  });

  it("should enforce the admin allowlist only when it is configured", async () => {
    vi.stubEnv("COGNITO_ADMIN_SUB", "admin-sub");
    await expect(verifyAccessToken(await sign(accessClaims))).resolves.toBeDefined();

    vi.stubEnv("COGNITO_ADMIN_SUB", " admin-sub ");
    await expect(verifyAccessToken(await sign(accessClaims))).resolves.toBeDefined();

    vi.stubEnv("COGNITO_ADMIN_SUB", "someone-else");
    await expect(verifyAccessToken(await sign(accessClaims))).rejects.toThrow("configured admin");
  });
});

describe("verifyIdToken", () => {
  it("should refuse an ID token from another sign-in", async () => {
    await expect(verifyIdToken(await sign(idClaims), "n2")).rejects.toThrow("this sign-in");
    const withoutNonce = { ...idClaims, nonce: undefined };
    await expect(verifyIdToken(await sign(withoutNonce), "")).rejects.toThrow("this sign-in");
  });

  it("should accept an ID token issued to this app client", async () => {
    await expect(verifyIdToken(await sign(idClaims), "n1")).resolves.toBeDefined();
  });

  it("should reject an access token and another client's ID token", async () => {
    await expect(verifyIdToken(await sign(accessClaims), "n1")).rejects.toThrow();
    const mixed = await sign({ ...accessClaims, aud: "test-client" });
    await expect(verifyIdToken(mixed, "n1")).rejects.toThrow("id token");
    await expect(
      verifyIdToken(await sign({ ...idClaims, aud: "other-client" }), "n1")
    ).rejects.toThrow("app client");
  });
});
