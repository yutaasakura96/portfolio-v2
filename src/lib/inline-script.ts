/**
 * Serialize a value for use inside an inline `<script>`. Escaping "<" stops a
 * stored value from closing the script tag; the result is still valid JSON.
 */
export function toInlineScriptJson(value: unknown): string {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}
