import type { NextConfig } from "next";

// Studio generates the pages and the Identity review independently checks
// them. Both routes need the same local fonts for accented names and titles.
const proofFonts = ["./node_modules/@fontsource/*/files/*-{latin,latin-ext,vietnamese}-{100,200,300,400,500,600,700,800,900}-normal.woff2"];

const nextConfig: NextConfig = {
  serverExternalPackages: ["@electric-sql/pglite", "pg", "fontkit"],
  outputFileTracingIncludes:{
    "/api/studio":proofFonts,
    "/api/identity/*":proofFonts,
  },
  poweredByHeader: false,
  webpack: (config, { isServer }) => {
    if (!isServer) {
      config.resolve.alias = { ...config.resolve.alias, "onnxruntime-node": false };
      config.resolve.fallback = { ...(config.resolve.fallback ?? {}), fs: false, path: false, crypto: false };
    }
    return config;
  },
};

export default nextConfig;
