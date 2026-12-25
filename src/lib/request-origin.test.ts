// @vitest-environment node
import { describe, expect, it } from "vitest";
import { isCrossSiteRequest } from "./request-origin";

describe("isCrossSiteRequest", () => {
  it.each([
    ["same-origin", { "sec-fetch-site": "same-origin" }],
    ["typed address", { "sec-fetch-site": "none" }],
    ["no browser headers", {}],
    ["matching Origin", { origin: "https://a.dev", host: "a.dev" }],
    [
      "matching forwarded host",
      { origin: "https://a.dev", host: "x", "x-forwarded-host": "a.dev" },
    ],
  ])("should allow %s", (_name, headers) => {
    expect(isCrossSiteRequest(new Headers(headers as Record<string, string>))).toBe(false);
  });

  it.each([
    ["cross-site", { "sec-fetch-site": "cross-site" }],
    ["another subdomain", { "sec-fetch-site": "same-site" }],
    ["foreign Origin", { origin: "https://evil.example", host: "a.dev" }],
    ["opaque Origin", { origin: "null", host: "a.dev" }],
  ])("should refuse %s", (_name, headers) => {
    expect(isCrossSiteRequest(new Headers(headers as Record<string, string>))).toBe(true);
  });
});
