import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // GitHub Pages build (see .github/workflows/pages.yml)
  ...(process.env.GITHUB_PAGES && {
    output: "export" as const,
    basePath: process.env.BASE_PATH,
    trailingSlash: true,
    env: { NEXT_PUBLIC_BASE_PATH: process.env.BASE_PATH },
    images: { unoptimized: true },
  }),
  devIndicators: false,
  cacheComponents: !process.env.GITHUB_PAGES,
  partialPrefetching: !process.env.GITHUB_PAGES,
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
