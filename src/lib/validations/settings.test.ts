// @vitest-environment node
import { describe, expect, it } from "vitest";
import { siteSettingsUpdateSchema } from "./settings";

const parse = (googleAnalyticsId?: string) =>
  siteSettingsUpdateSchema.safeParse({
    siteName: "Site",
    email: "owner@example.test",
    googleAnalyticsId,
  });

describe("siteSettingsUpdateSchema googleAnalyticsId", () => {
  it.each(["G-ABC123DEF4", "UA-12345678-1", "GT-ABC123", "", undefined])(
    "should accept %s",
    (id) => {
      expect(parse(id).success).toBe(true);
    }
  );

  it("should trim surrounding spaces", () => {
    expect(parse(" G-ABC123DEF4 ").data?.googleAnalyticsId).toBe("G-ABC123DEF4");
  });

  it.each(["');alert(1);//", "G-ABC'123", "G-ABC</script>", "G-ABC&x=1", "ABC123"])(
    "should reject %s",
    (id) => {
      expect(parse(id).success).toBe(false);
    }
  );
});
