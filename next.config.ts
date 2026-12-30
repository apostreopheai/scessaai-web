import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  devIndicators: false,

  async rewrites() {
    return [
      {
        source: "/__/auth/:path*",
        destination:
          "https://scessaai.firebaseapp.com/__/auth/:path*",
      },
    ];
  },
};

export default nextConfig;