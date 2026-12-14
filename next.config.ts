import type { NextConfig } from "next";

const config: NextConfig = {
  serverExternalPackages: ["sharp", "nodemailer"],
  poweredByHeader: false,
  async redirects() {
    return [{ source: "/login", destination: "/signin", permanent: false }];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "same-origin" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
        ],
      },
      { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache" }] },
      // The sprite keeps one address across releases, so a day fresh and a week served stale while it checks for a new one.
      { source: "/icons.svg", headers: [{ key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" }] },
    ];
  },
};

export default config;
