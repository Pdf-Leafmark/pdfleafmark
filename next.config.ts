import { execSync } from "node:child_process";
import type { NextConfig } from "next";

/**
 * The commit this build was made from, shown in the footer so visitors can
 * match the running site to the public source. Cloudflare Pages and GitHub
 * Actions provide it; local builds read it from git.
 */
function commitSha(): string {
  const fromCi = process.env.CF_PAGES_COMMIT_SHA || process.env.GITHUB_SHA;
  if (fromCi) return fromCi;
  try {
    return execSync("git rev-parse HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
  } catch {
    return "";
  }
}

const nextConfig: NextConfig = {
  // Inlined at build time (see lib/site.ts).
  env: { NEXT_PUBLIC_COMMIT_SHA: commitSha() },
  // Static export: plain files in /out, no Node server in production.
  output: "export",
  // The default image optimizer needs a server.
  images: { unoptimized: true },
  // /merge-pdf/ -> merge-pdf/index.html, avoids 404s on static hosts.
  trailingSlash: true,
  turbopack: {
    // See lib/browser/empty.ts.
    resolveAlias: { fs: { browser: "./lib/browser/empty.ts" } },
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
