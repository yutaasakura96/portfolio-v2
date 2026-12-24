interface CspOptions {
  isDev: boolean;
  assetHost: string;
  sentryDsn?: string;
}

function originOf(url: string | undefined): string[] {
  if (!url || !URL.canParse(url)) return [];
  return [new URL(url).origin];
}

/**
 * Build the site-wide Content-Security-Policy value.
 *
 * `script-src` needs 'unsafe-inline' because public pages are ISR-rendered:
 * Next.js nonces require dynamic rendering, and its inline bootstrap scripts
 * would otherwise be blocked. The policy still restricts where scripts load
 * from, where data can be sent, framing, plugins, and base/form hijacking.
 */
export function buildContentSecurityPolicy({ isDev, assetHost, sentryDsn }: CspOptions): string {
  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    "script-src": [
      "'self'",
      "'unsafe-inline'",
      ...(isDev ? ["'unsafe-eval'"] : []),
      "https://www.googletagmanager.com",
    ],
    "style-src": ["'self'", "'unsafe-inline'"],
    // Skill icons and markdown images may come from any HTTPS host.
    "img-src": ["'self'", "data:", "blob:", "https:"],
    "font-src": ["'self'", "data:"],
    "connect-src": [
      "'self'",
      ...(isDev ? ["ws:"] : []),
      "https://www.googletagmanager.com",
      "https://*.google-analytics.com",
      "https://*.analytics.google.com",
      ...originOf(sentryDsn),
    ],
    "worker-src": ["'self'", "blob:"],
    // Resume and certificate PDFs are previewed in iframes.
    "frame-src": ["'self'", `https://${assetHost}`],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'"],
    "frame-ancestors": ["'none'"],
  };

  return Object.entries(directives)
    .map(([name, sources]) => `${name} ${sources.join(" ")}`)
    .join("; ");
}
