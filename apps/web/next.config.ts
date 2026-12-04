import type { NextConfig } from "next";

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // Location only for LifePilot itself (Settings → Sky, for sunrise and sunset), never for embedded frames.
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(self)" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
];

const config: NextConfig = {
  transpilePackages: ["@lifepilot/core", "@lifepilot/db"],
  poweredByHeader: false,
  typedRoutes: true,
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // Document files are shown in a frame on LifePilot's own page; that route sets SAMEORIGIN itself.
      { source: "/:path((?!api/v1/documents/[^/]+/file$).*)", headers: [{ key: "X-Frame-Options", value: "DENY" }] },
    ];
  },
};

export default config;
