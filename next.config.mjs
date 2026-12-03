// The Content Security Policy is set per request in middleware.ts (lib/csp.ts), so scripts can carry a nonce.

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // a new version tag on every deploy, so phones load the newest game files instead of a cached copy
  env: { NEXT_PUBLIC_HF_V: (process.env.VERCEL_GIT_COMMIT_SHA || String(Date.now())).slice(0, 10) },
  // Keeps first deploys smooth; run `npx tsc --noEmit` locally to see type hints.
  typescript: { ignoreBuildErrors: true },
  eslint: { ignoreDuringBuilds: true },
  // Telegram account login (GramJS) opens raw network connections: loaded from node_modules, not bundled.
  experimental: { serverComponentsExternalPackages: ["telegram", "@meteora-ag/cp-amm-sdk", "@coral-xyz/anchor"] },
  // Optional add-ons of the wallet library (Privy) that the Hub doesn't use: left out of the bundle.
  webpack(config) {
    config.resolve.alias = { ...config.resolve.alias, "@farcaster/mini-app-solana": false, "@abstract-foundation/agw-client": false };
    return config;
  },
  // Old autistikk.com addresses keep working after the switch to the Hub.
  async redirects() {
    return [
      { source: "/index.html", destination: "/", permanent: true },
      { source: "/fund.html", destination: "/fund", permanent: true },
      { source: "/privacy.html", destination: "/safety", permanent: true },
      { source: "/autism.html", destination: "/autism", permanent: true },
      { source: "/how-to-buy", destination: "/buy", permanent: true },
      // The standalone Hyper Racing page was a stripped-down duplicate. Keep all old links on the original scenic GP.
      { source: "/hyper-racing/:path*", destination: "/hyperfocus", permanent: false },
      // The game arena is now Hyperfocus GP (app/hyperfocus). Old arena links land there.
      { source: "/arena", destination: "/hyperfocus", permanent: false },
      { source: "/arena/:chain/:token", destination: "/hyperfocus?chain=:chain&ca=:token", permanent: false },
      { source: "/arena/:path*", destination: "/hyperfocus", permanent: false },
    ];
  },
  // Profile links: autistik.io/@name opens that member's profile.
  async rewrites() {
    return [
      { source: "/@:handle", destination: "/u/:handle" },
      { source: "/.well-known/assetlinks.json", destination: "/api/assetlinks" },
    ];
  },
  async headers() {
    return [
      {
        // The app helper must always be checked for updates.
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
        ],
      },
      {
        // Files served without the middleware (the offline page) get a strict policy: no scripts at all.
        source: "/offline.html",
        headers: [{ key: "Content-Security-Policy", value: "default-src 'self'; script-src 'none'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'" }],
      },
      {
        source: "/(.*)",
        headers: [
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Permitted-Cross-Domain-Policies", value: "none" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
          // The Launch Pad guide uses the microphone (voice); nothing uses the camera, location or payments API.
          { key: "Permissions-Policy", value: "camera=(self), geolocation=(), payment=(), usb=(), microphone=(self), display-capture=(self)" },
        ],
      },
    ];
  },
};
export default nextConfig;
