/**
 * True only for files under `resume/` on this site's own asset host. The download
 * route fetches this URL from the server, so any other address is refused.
 */
export function isResumeAssetUrl(value: string): boolean {
  const assetUrl = process.env.NEXT_PUBLIC_CLOUDFRONT_URL;
  if (!assetUrl || !URL.canParse(assetUrl) || !URL.canParse(value)) return false;
  const url = new URL(value);
  return (
    url.protocol === "https:" &&
    url.host === new URL(assetUrl).host &&
    url.pathname.startsWith("/resume/")
  );
}
