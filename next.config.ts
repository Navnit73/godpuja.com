import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV !== "production";
// HTTPS-only directives (HSTS, upgrade-insecure-requests) are sent only when the site is served over https.
// upgrade-insecure-requests on a plain-http origin rewrites same-origin navigations to https:// and breaks the site
// (e.g. `next start` locally or a staging box without TLS). Headers are fixed at build time: build with the real SITE_URL.
const httpsSite = !isDev && (process.env.SITE_URL ?? "").startsWith("https://");

/**
 * Content Security Policy. Static (set here, not per request) because `cacheComponents` prerenders page shells,
 * and a per-request nonce cannot be embedded in a prerendered shell. Consequences, accepted deliberately:
 *  - script-src needs 'unsafe-inline' for Next's inline RSC/bootstrap scripts. XSS defence for CMS content is the
 *    sanitiser (server/markdown.ts); CSP still blocks scripts from any other origin, plugins, <base> hijacking,
 *    cross-site form posts, framing and fetch/XHR to other origins.
 *  - script/connect allow only Google Tag Manager / Analytics, and the app loads them only after consent.
 *  - media-src allows any https origin (audio hosting is the owner's choice).
 *  - img-src allows any https origin because admins may paste image URLs from any host.
 * Dev additionally needs 'unsafe-eval' (React debugging) and websockets (HMR).
 */
const CSP = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' https://www.googletagmanager.com https://checkout.razorpay.com${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self'",
  `connect-src 'self' https://*.google-analytics.com https://*.analytics.google.com https://www.googletagmanager.com https://api.razorpay.com https://lumberjack.razorpay.com${isDev ? " ws: wss:" : ""}`,
  "media-src 'self' https:", // aarti/mantra audio may be hosted on any https origin (rights are enforced in the app)
  "frame-src https://api.razorpay.com https://checkout.razorpay.com", // Razorpay Checkout runs in its own frame
  "worker-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  ...(httpsSite ? ["upgrade-insecure-requests"] : []),
].join("; ");

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  cacheLife: {
    catalog: { stale: 120, revalidate: 300, expire: 3600 },
    listing: { stale: 60, revalidate: 120, expire: 3600 },
    product: { stale: 60, revalidate: 120, expire: 3600 },
    editorial: { stale: 60, revalidate: 60, expire: 3600 },
    chrome: { stale: 60, revalidate: 60, expire: 3600 },
    settings: { stale: 300, revalidate: 300, expire: 86400 },
    sitemap: { stale: 300, revalidate: 900, expire: 86400 },
    miss: { stale: 15, revalidate: 15, expire: 60 },
  },
  images: {
    formats: ["image/avif", "image/webp"],
    minimumCacheTTL: 2592000,
    remotePatterns: [{ protocol: "https", hostname: "res.cloudinary.com" }],
  },
  async redirects() {
    // The CMS page "home" is the homepage; keep a single canonical URL.
    return [{ source: "/home", destination: "/", permanent: true }];
  },
  poweredByHeader: false,
  async headers() {
    return [
      {
        // Hardening for every response.
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: CSP },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(self \"https://api.razorpay.com\")" },
          ...(httpsSite ? [{ key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" }] : []),
        ],
      },
      {
        // Order confirmation URLs carry a secret access token: same protections as preview links.
        source: "/order/:path*",
        headers: [
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
          { key: "Cache-Control", value: "no-store" },
        ],
      },
      {
        // Shared playlists: anyone with the link may listen, but the link is not for search engines.
        source: "/playlists/:path*",
        headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }, { key: "Referrer-Policy", value: "no-referrer" }],
      },
      {
        // Secret-token preview: never leak the URL via Referer, never index, never cache.
        source: "/preview/:path*",
        headers: [
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
          { key: "Cache-Control", value: "no-store" },
        ],
      },
    ];
  },
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
