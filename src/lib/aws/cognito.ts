import { createRemoteJWKSet, jwtVerify, type JWTPayload } from "jose";

export const COGNITO_CONFIG = {
  region: process.env.COGNITO_REGION!,
  userPoolId: process.env.COGNITO_USER_POOL_ID!,
  clientId: process.env.COGNITO_CLIENT_ID!,
  clientSecret: process.env.COGNITO_CLIENT_SECRET!,
  domain: process.env.COGNITO_DOMAIN!,
};

export const COGNITO_ISSUER = `https://cognito-idp.${COGNITO_CONFIG.region}.amazonaws.com/${COGNITO_CONFIG.userPoolId}`;
export const COGNITO_JWKS_URI = `${COGNITO_ISSUER}/.well-known/jwks.json`;

// Cache the JWKS keyset (jose handles key rotation automatically). Created on
// first use so importing this module never depends on env vars being set.
let jwks: ReturnType<typeof createRemoteJWKSet> | null = null;

function getJwks() {
  jwks ??= createRemoteJWKSet(new URL(COGNITO_JWKS_URI));
  return jwks;
}

/** Checks shared by both token types: configured client, and the optional admin allowlist. */
function assertTrustedClaims(
  payload: JWTPayload,
  tokenUse: "access" | "id",
  tokenClientId: unknown
): void {
  // Compare against a non-empty value: a missing env var must not match a missing claim.
  if (!COGNITO_CONFIG.clientId || tokenClientId !== COGNITO_CONFIG.clientId) {
    throw new Error("Token was not issued for this app client");
  }
  if (payload.token_use !== tokenUse) {
    throw new Error(`Expected a Cognito ${tokenUse} token`);
  }
  const adminSub = process.env.COGNITO_ADMIN_SUB?.trim();
  if (adminSub && payload.sub !== adminSub) {
    throw new Error("Token subject is not the configured admin");
  }
}

/**
 * Verify a Cognito access token issued to this app client.
 * Cognito access tokens carry the client in `client_id` and have no `aud`.
 */
export async function verifyAccessToken(token: string): Promise<JWTPayload> {
  const { payload } = await jwtVerify(token, getJwks(), { issuer: COGNITO_ISSUER });
  assertTrustedClaims(payload, "access", payload.client_id);
  return payload;
}

/**
 * Verify a Cognito ID token issued to this app client (the client is in `aud`) for
 * the sign-in that sent `nonce`.
 */
export async function verifyIdToken(token: string, nonce: string): Promise<JWTPayload> {
  const { payload } = await jwtVerify(token, getJwks(), { issuer: COGNITO_ISSUER });
  assertTrustedClaims(payload, "id", payload.aud);
  if (!nonce || payload.nonce !== nonce) {
    throw new Error("ID token does not belong to this sign-in");
  }
  return payload;
}

/**
 * Exchange an authorization code for tokens via Cognito token endpoint.
 */
export async function exchangeCodeForTokens(
  code: string,
  redirectUri: string,
  codeVerifier: string
) {
  const tokenEndpoint = `https://${COGNITO_CONFIG.domain}/oauth2/token`;

  // Cognito requires Basic auth for confidential clients
  const credentials = Buffer.from(
    `${COGNITO_CONFIG.clientId}:${COGNITO_CONFIG.clientSecret}`
  ).toString("base64");

  const response = await fetch(tokenEndpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization: `Basic ${credentials}`,
    },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri,
      code_verifier: codeVerifier,
      client_id: COGNITO_CONFIG.clientId,
    }),
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`Token exchange failed: ${error}`);
  }

  return response.json() as Promise<{
    access_token: string;
    id_token: string;
    refresh_token: string;
    expires_in: number;
    token_type: string;
  }>;
}

/**
 * Revoke a refresh token via Cognito's revocation endpoint.
 * Should be called on sign-out to invalidate the token server-side.
 */
export async function revokeToken(refreshToken: string): Promise<void> {
  const revokeEndpoint = `https://${COGNITO_CONFIG.domain}/oauth2/revoke`;

  const credentials = Buffer.from(
    `${COGNITO_CONFIG.clientId}:${COGNITO_CONFIG.clientSecret}`
  ).toString("base64");

  const response = await fetch(revokeEndpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization: `Basic ${credentials}`,
    },
    body: new URLSearchParams({
      token: refreshToken,
      client_id: COGNITO_CONFIG.clientId,
    }),
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`Token revocation failed: ${error}`);
  }
}

/**
 * Refresh an access token using a refresh token.
 */
export async function refreshAccessToken(refreshToken: string) {
  const tokenEndpoint = `https://${COGNITO_CONFIG.domain}/oauth2/token`;

  const credentials = Buffer.from(
    `${COGNITO_CONFIG.clientId}:${COGNITO_CONFIG.clientSecret}`
  ).toString("base64");

  const response = await fetch(tokenEndpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization: `Basic ${credentials}`,
    },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: refreshToken,
      client_id: COGNITO_CONFIG.clientId,
    }),
  });

  if (!response.ok) {
    throw new Error("Token refresh failed");
  }

  return response.json() as Promise<{
    access_token: string;
    id_token: string;
    expires_in: number;
    token_type: string;
  }>;
}
