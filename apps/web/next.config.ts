import type { NextConfig } from "next";
import { PHASE_PRODUCTION_BUILD } from "next/constants";
import { assertVercelBuildEnv } from "./lib/env";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  experimental: {
    // The app has several root layouts and no top-level one, so unmatched addresses need this (app/global-not-found.tsx).
    globalNotFound: true,
    // Applies to every Server Action (default 1mb) and counts the whole multipart body, so it has to
    // be larger than the largest upload, a 2 MB menu image (M2-BE-09). The actions themselves still
    // refuse a menu image over 2 MB and a logo over 1 MB.
    serverActions: { bodySizeLimit: "3mb" },
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default function config(phase: string): NextConfig {
  // `next typegen` also loads the config in the production build phase, so the phase
  // alone can't identify a build. argv[2] is the Next CLI's command. If that ever
  // stops matching, typegen fails loudly and builds are still checked.
  const isTypegen = process.argv[2] === "typegen";
  // Vercel builds only: fail on a bad or missing variable (names only).
  if (phase === PHASE_PRODUCTION_BUILD && !isTypegen) assertVercelBuildEnv();
  return nextConfig;
}
