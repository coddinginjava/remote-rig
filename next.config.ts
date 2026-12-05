import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  serverExternalPackages: ["firebase-admin"],
  onDemandEntries: {
    // Keep compiled dev routes warm in memory to avoid stale ChunkLoadError during demos
    maxInactiveAge: 60 * 60 * 1000,
    pagesBufferLength: 25,
  },
};

export default nextConfig;
