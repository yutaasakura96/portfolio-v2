import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { JsonLd } from "./JsonLd";

describe("JsonLd", () => {
  it("should keep a closing script tag in a value inside the JSON", () => {
    const data = { name: "</script><script>window.injected = 1</script><!-- <b> & 日本語" };
    const doc = new DOMParser().parseFromString(
      renderToStaticMarkup(<JsonLd data={data} />),
      "text/html"
    );

    const scripts = doc.querySelectorAll("script");
    expect(scripts).toHaveLength(1);
    expect(JSON.parse(scripts[0].textContent ?? "")).toEqual(data);
  });
});
