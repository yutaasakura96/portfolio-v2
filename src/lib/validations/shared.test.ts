import { describe, expect, it } from "vitest";
import { httpUrl } from "./shared";

describe("httpUrl", () => {
  it.each(["https://example.com/a?b=1", "http://localhost:3000/x"])("should accept %s", (url) => {
    expect(httpUrl().safeParse(url).success).toBe(true);
  });

  it.each(["javascript:alert(1)", "data:text/html,x", "ftp://example.com", "not a url", ""])(
    "should reject %j",
    (url) => {
      expect(httpUrl().safeParse(url).success).toBe(false);
    }
  );
});
