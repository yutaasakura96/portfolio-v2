// @vitest-environment node
import { describe, expect, it } from "vitest";
import { buildContentSecurityPolicy } from "./csp";

const base = { isDev: false, assetHost: "cdn.example.com" };

describe("buildContentSecurityPolicy", () => {
  it("should allow eval and websockets only in development", () => {
    expect(buildContentSecurityPolicy(base)).not.toMatch(/unsafe-eval|ws:/);
    expect(buildContentSecurityPolicy({ ...base, isDev: true })).toMatch(/unsafe-eval.*ws:/);
  });

  it("should expose only the origin of the Sentry DSN, never its key", () => {
    const policy = buildContentSecurityPolicy({
      ...base,
      sentryDsn: "https://publickey@o1.ingest.sentry.io/42",
    });
    expect(policy).toContain("https://o1.ingest.sentry.io");
    expect(policy).not.toContain("publickey");
  });

  it("should tolerate a missing or malformed DSN", () => {
    expect(buildContentSecurityPolicy({ ...base, sentryDsn: "" })).toContain("connect-src 'self'");
    expect(buildContentSecurityPolicy({ ...base, sentryDsn: "nope" })).not.toContain("nope");
  });
});
