// @vitest-environment node
import { describe, expect, it } from "vitest";
import { getClientIp } from "./rate-limit";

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

  it("should fall back to localhost when the header is missing or blank", () => {
    expect(getClientIp(requestWith())).toBe("127.0.0.1");
    expect(getClientIp(requestWith("1.1.1.1, "))).toBe("127.0.0.1");
  });
});
