import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  // Turns off /_next/image, which is there for everybody otherwise. No page here uses it, and it
  // hands what it is given to a library for pictures that has let strangers in more than once.
  images: { unoptimized: true },
  headers: async () => [
    {
      source: "/:path*",
      headers: [
        // No other site shows this one in a frame, to have somebody click on what they do not see.
        { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
        { key: "X-Frame-Options", value: "DENY" }, // the same, for older browsers
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      ],
    },
  ],
};

export default nextConfig;
