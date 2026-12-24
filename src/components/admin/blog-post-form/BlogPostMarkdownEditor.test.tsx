import { render, waitFor } from "@testing-library/react";
import { FormProvider, useForm } from "react-hook-form";
import { describe, expect, it } from "vitest";
import { BlogPostMarkdownEditor } from "./BlogPostMarkdownEditor";
import type { BlogPostFormValues } from "./types";

const content = [
  "# Safe heading",
  "",
  "**bold text**",
  "",
  "```js",
  "const a = 1;",
  "```",
  "",
  '<script async src="https://example.test/x.js"></script>',
  "",
  '<iframe src="https://example.test/"></iframe>',
  "",
  '<img src="x" onerror="alert(1)">',
  "",
  '<a href="javascript:alert(1)">link</a>',
].join("\n");

function Harness() {
  const form = useForm<BlogPostFormValues>({
    defaultValues: { content } as BlogPostFormValues,
  });
  return (
    <FormProvider {...form}>
      <BlogPostMarkdownEditor />
    </FormProvider>
  );
}

describe("BlogPostMarkdownEditor preview", () => {
  it("should render Markdown but drop active HTML", async () => {
    const { container } = render(<Harness />);
    const preview = await waitFor(
      () => {
        const el = container.querySelector<HTMLElement>(".wmde-markdown");
        if (!el?.querySelector("strong")) throw new Error("preview not ready");
        return el;
      },
      { timeout: 10_000 }
    );

    expect(preview.querySelector("h1")).toHaveTextContent("Safe heading");
    expect(preview.querySelector("pre code .token")).not.toBeNull();
    expect(preview.querySelector("script, iframe")).toBeNull();
    expect(preview.querySelector("[onerror]")).toBeNull();
    expect(preview.querySelector('a[href^="javascript:"]')).toBeNull();
  }, 15_000);
});
