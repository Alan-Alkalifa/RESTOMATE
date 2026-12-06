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
    // Applies to every Server Action (default 1mb). A 1 MB logo plus the multipart overhead has to
    // fit (M1-BE-02); the action itself still refuses a logo over 1 MB.
    serverActions: { bodySizeLimit: "2mb" },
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
