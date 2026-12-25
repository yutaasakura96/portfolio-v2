/**
 * True when a browser says that another site started this request. It is a second
 * control behind the SameSite cookies. Clients that send neither header, such as
 * the MCP server, are not browsers and hold no cookies, so they pass.
 */
export function isCrossSiteRequest(headers: Pick<Headers, "get">): boolean {
  const site = headers.get("sec-fetch-site");
  if (site) return site !== "same-origin" && site !== "none";

  const origin = headers.get("origin");
  if (!origin) return false;
  const host = headers.get("x-forwarded-host") ?? headers.get("host");
  return !URL.canParse(origin) || new URL(origin).host !== host;
}
