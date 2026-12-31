import type { NextConfig } from "next";
import { oldBrowserRewrites, writeOldBrowsers } from "./oldBrowsers/make";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // the Android app: a phone must take it as an app, and always the newest one
  headers: async () => [
    {
      source: "/download/:file*.apk",
      headers: [
        { key: "Content-Type", value: "application/vnd.android.package-archive" },
        { key: "Content-Disposition", value: 'attachment; filename="dyna-ai.apk"' },
        { key: "Cache-Control", value: "public, max-age=0, must-revalidate" },
      ],
    },
  ],
  // phones with an old browser part get a second version of the CSS and the scripts; see oldBrowsers/make.ts
  rewrites: async () => ({ beforeFiles: oldBrowserRewrites, afterFiles: [], fallback: [] }),
  compiler: { runAfterProductionCompile: writeOldBrowsers },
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
