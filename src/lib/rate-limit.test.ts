// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

const { limitMock } = vi.hoisted(() => ({ limitMock: vi.fn() }));
vi.mock("@upstash/redis", () => ({ Redis: class {} }));
vi.mock("@upstash/ratelimit", () => ({
  Ratelimit: class {
    static slidingWindow = vi.fn();
    limit = limitMock;
  },
}));

import { getClientIp, rateLimit } from "./rate-limit";

function requestWith(forwardedFor?: string): Request {
  return new Request("http://localhost/", {
    headers: forwardedFor === undefined ? {} : { "x-forwarded-for": forwardedFor },
  });
}

describe("getClientIp", () => {
  it("should return the only address when there is one", () => {
    expect(getClientIp(requestWith("203.0.113.7"))).toBe("203.0.113.7");
  });

  it("should ignore addresses the client prepended", () => {
    expect(getClientIp(requestWith("1.1.1.1, 2.2.2.2, 203.0.113.7"))).toBe("203.0.113.7");
  });

  it.each([
    ["2001:db8:1:2:3:4:5:6", "2001:db8:1:2::/64"],
    ["2001:db8:1:2::9", "2001:db8:1:2::/64"],
    ["2001:0db8:0001:0002::9", "2001:db8:1:2::/64"],
    ["2001:db8::1", "2001:db8:0:0::/64"],
    ["::1", "0:0:0:0::/64"],
    ["::ffff:203.0.113.7", "203.0.113.7"],
    ["not-an-address", "not-an-address"],
  ])("should group %s as %s", (address, group) => {
    expect(getClientIp(requestWith(address))).toBe(group);
  });

  it("should fall back to localhost when the header is missing or blank", () => {
    expect(getClientIp(requestWith())).toBe("127.0.0.1");
    expect(getClientIp(requestWith("1.1.1.1, "))).toBe("127.0.0.1");
  });
});

describe("rateLimit", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("should allow a request the limiter approved", async () => {
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://redis.example");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "test-token");
    limitMock.mockResolvedValue({ success: true, remaining: 4, reset: 1 });
    expect((await rateLimit("key", 5, 60_000)).success).toBe(true);
  });

  it("should refuse when the limiter times out, although the library reports success", async () => {
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://redis.example");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "test-token");
    vi.spyOn(console, "error").mockImplementation(() => {});
    limitMock.mockResolvedValue({ success: true, remaining: 0, reset: 0, reason: "timeout" });
    expect((await rateLimit("key", 5, 60_000)).success).toBe(false);
  });
});
