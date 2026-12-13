#!/usr/bin/env node
/**
 * Post-build workaround for Next.js 16 static export segment prefetching.
 *
 * `next build` writes nested route segment data such as
 *   out/privacy/__next.privacy/__PAGE__.txt
 * but the client router requests the dotted name
 *   /privacy/__next.privacy.__PAGE__.txt
 * A plain static host like Cloudflare Pages then answers 404 and the prefetch is wasted.
 * This writes a flat, dotted copy next to every nested segment file.
 * Remove it once Next.js exports the flat names itself (check after upgrading: the
 * "no console errors" E2E test fails if the 404 comes back).
 */
import { copyFile, readdir } from "node:fs/promises";
import path from "node:path";

const OUT_DIR = path.resolve(process.argv[2] ?? "out");

const entries = await readdir(OUT_DIR, { withFileTypes: true, recursive: true });
let copied = 0;
for (const entry of entries) {
  if (!entry.isFile() || !entry.name.endsWith(".txt")) continue;
  const dir = entry.parentPath ?? entry.path;
  const rel = path.relative(OUT_DIR, dir).split(path.sep);
  // Find the nearest "__next.*" folder in the path and flatten everything from it down.
  const start = rel.findIndex((part) => part.startsWith("__next."));
  if (start === -1) continue;
  const flatName = [...rel.slice(start), entry.name].join(".");
  const target = path.join(OUT_DIR, ...rel.slice(0, start), flatName);
  await copyFile(path.join(dir, entry.name), target);
  copied += 1;
}
console.log(`fix-segment-prefetch: wrote ${copied} flat segment file(s)`);
