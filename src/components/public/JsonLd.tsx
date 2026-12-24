import { toInlineScriptJson } from "@/lib/inline-script";

interface JsonLdProps {
  data: Record<string, unknown>;
}

export function JsonLd({ data }: JsonLdProps) {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: toInlineScriptJson(data) }}
    />
  );
}
