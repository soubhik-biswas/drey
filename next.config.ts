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
    ];
  },
};

export default config;
