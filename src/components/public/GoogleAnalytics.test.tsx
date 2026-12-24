import { render } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { GoogleAnalytics } from "./GoogleAnalytics";

vi.mock("next/script", () => ({
  default: ({ src, children }: { src?: string; children?: ReactNode }) => (
    <div data-testid={src ? "loader" : "inline"} data-src={src}>
      {children}
    </div>
  ),
}));

/** Run the inline snippet the way a browser would and return the gtag calls. */
function runInline(code: string) {
  const win: { dataLayer?: IArguments[]; injected?: boolean } = {};
  new Function("window", `with (window) { ${code} }`)(win);
  return { win, calls: (win.dataLayer ?? []).map((args) => Array.from(args)) };
}

describe("GoogleAnalytics", () => {
  it("should configure a normal measurement ID", () => {
    const { getByTestId } = render(<GoogleAnalytics gaId="G-ABC123DEF4" />);
    const { calls } = runInline(getByTestId("inline").textContent ?? "");
    expect(calls[1]).toEqual(["config", "G-ABC123DEF4"]);
    expect(getByTestId("loader").dataset.src).toBe(
      "https://www.googletagmanager.com/gtag/js?id=G-ABC123DEF4"
    );
  });

  it("should treat a stored value containing code as plain text", () => {
    const gaId = "');window.injected=true;//</script>&x=1";
    const { getByTestId } = render(<GoogleAnalytics gaId={gaId} />);
    const code = getByTestId("inline").textContent ?? "";
    const { win, calls } = runInline(code);
    expect(win.injected).toBeUndefined();
    expect(calls[1]).toEqual(["config", gaId]);
    expect(code).not.toContain("</script");
    expect(new URL(getByTestId("loader").dataset.src ?? "").searchParams.get("id")).toBe(gaId);
  });
});
