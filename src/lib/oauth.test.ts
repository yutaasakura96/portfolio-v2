// @vitest-environment node
import { describe, expect, it } from "vitest";
import { pkceChallenge } from "./oauth";

describe("pkceChallenge", () => {
  it("should match the example in RFC 7636, appendix B", () => {
    expect(pkceChallenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk")).toBe(
      "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"
    );
  });
});
