import type { NextConfig } from "next";
import path from "node:path";
import bundleAnalyzer from "@next/bundle-analyzer";
import { withSentryConfig } from "@sentry/nextjs";
import { buildContentSecurityPolicy } from "./src/lib/csp";

const CLOUDFRONT_HOST = "d11brb6l7qspvw.cloudfront.net";

const withBundleAnalyzer = bundleAnalyzer({
  enabled: process.env.ANALYZE === "true",
});

const nextConfig: NextConfig = {
  // Stops `next dev` from writing its own instructions into AGENTS.md, which is
  // maintained by hand in this repo.
  agentRules: false,
  // Fix Turbopack workspace root detection when a stray package-lock.json
  // exists in a parent directory (e.g. /Documents/GitHub/package-lock.json).
  turbopack: {
    root: __dirname,
  },
  // Shared ISR cache backed by Upstash Redis. Amplify runs this app across
  // multiple Lambda instances, and Next's default per-instance filesystem cache
  // means `revalidatePath()` only invalidates the instance that handled the
  // mutation. See the header comment in cache-handler.js for the full rationale.
  //
  // The file is plain CommonJS at the repo root because Next `import()`s it from
  // disk at runtime — it is NOT part of the bundle graph, so it needs no entry in
  // `serverExternalPackages`. `outputFileTracingIncludes` is belt-and-braces to
  // guarantee it lands in the Amplify compute bundle.
  cacheHandler: path.join(__dirname, "cache-handler.js"),
  cacheMaxMemorySize: 0, // the handler does its own bounded in-process caching
  outputFileTracingIncludes: {
    "/**/*": ["./cache-handler.js"],
  },
  // Required for sharp to work in Next.js 15+ serverless/Amplify environments
  serverExternalPackages: ["sharp", "@neondatabase/serverless", "@prisma/adapter-neon"],
  experimental: {
    staleTimes: {
      dynamic: 0,
      static: 30,
    },
    // Turbopack's build cache is on by default in Next 16 and writes ~280MB into
    // `.next/cache`. Amplify's artifact config is `baseDirectory: .next` with
    // `files: **/*`, so that cache gets deployed to Lambda alongside the app,
    // pushing the bundle past Amplify's ~209MB limit (see the size guard in
    // .github/workflows/ci.yml). Deleting it post-build is not an option either:
    // Amplify copies artifacts before the postBuild phase runs.
    //
    // Disabling it keeps `.next` at ~86MB. We lose incremental build caching,
    // but Amplify was restoring and re-uploading that 280MB on every build
    // anyway, so there is little to no wall-clock cost.
    turbopackFileSystemCacheForBuild: false,
  },
  poweredByHeader: false,
  async headers() {
    const securityHeaders = [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      {
        key: "Strict-Transport-Security",
        value: "max-age=31536000; includeSubDomains",
      },
      {
        key: "Permissions-Policy",
        value: "camera=(), microphone=(), geolocation=()",
      },
      {
        key: "Content-Security-Policy",
        value: buildContentSecurityPolicy({
          isDev: process.env.NODE_ENV === "development",
          assetHost: CLOUDFRONT_HOST,
          sentryDsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
        }),
      },
    ];

    return [
      {
        source: "/(.*)",
        headers: securityHeaders,
      },
      {
        source: "/((?!api|_next|admin).*)",
        headers: [
          {
            key: "Cache-Control",
            // The CDN is not cleared when content is withdrawn, so this bounds how
            // long an old copy can be shown.
            value: "public, s-maxage=10, stale-while-revalidate=300",
          },
        ],
      },
      {
        source: "/api/:path*",
        headers: [
          {
            key: "Cache-Control",
            value: "no-store, no-cache, must-revalidate",
          },
        ],
      },
      {
        source: "/admin/:path*",
        headers: [
          {
            key: "Cache-Control",
            value: "private, no-cache, no-store, must-revalidate",
          },
        ],
      },
    ];
  },
  images: {
    // Only imported images; no other address on this site goes through the optimizer.
    localPatterns: [{ pathname: "/_next/static/media/**", search: "" }],
    remotePatterns: [
      {
        // Pinned to this distribution on purpose. `*.cloudfront.net` would allow
        // ANY CloudFront distribution — it is a shared public AWS domain, so
        // anyone can create one — letting an attacker feed arbitrary images to
        // /_next/image for server-side decoding by sharp/libvips. That was the
        // reachability path behind the AVIF RCE (GHSA-2xp9-vwfh-vxw4). Keep this
        // in sync with CLOUDFRONT_DOMAIN in .env / Amplify Console env vars.
        protocol: "https",
        hostname: CLOUDFRONT_HOST,
        search: "",
      },
      {
        protocol: "https",
        hostname: "images.credly.com",
        search: "",
      },
    ],
  },
};

export default withSentryConfig(withBundleAnalyzer(nextConfig), {
  org: "personal-projects-ge",
  project: "portfolio-v2",
  silent: !process.env.CI,
  widenClientFileUpload: true,
  sourcemaps: {
    deleteSourcemapsAfterUpload: true,
  },
  webpack: {
    treeshake: {
      removeDebugLogging: true,
    },
  },
});
