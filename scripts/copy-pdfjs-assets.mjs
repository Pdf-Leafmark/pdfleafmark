#!/usr/bin/env node
/**
 * Copies the pdf.js runtime files into public/vendor/pdfjs-<version>/ so they are served
 * from our own origin (AGENTS.md: self-host libraries and WASM, no CDNs).
 *
 * Source: the pdfjs-dist package pinned by pnpm-lock.yaml, so the worker always matches the
 * library version. The folder name carries the version, so a pdf.js upgrade never mixes a
 * cached old worker with a new library.
 *
 *   pdf.worker.min.mjs   parses PDFs in a Web Worker
 *   standard_fonts/      the 14 standard PDF fonts, for files that do not embed them
 *   cmaps/               character maps for CJK text
 *   wasm/                JPEG 2000 / JBIG2 image decoders (needs 'wasm-unsafe-eval', already in the CSP)
 *   iccs/                colour profiles
 *
 * public/vendor/ is generated: it is in .gitignore. Runs before `dev` and `build`.
 */
import { cp, mkdir, readFile, readdir, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pkgDir = path.join(root, "node_modules", "pdfjs-dist");
const { version } = JSON.parse(await readFile(path.join(pkgDir, "package.json"), "utf8"));

const vendorDir = path.join(root, "public", "vendor");
const target = path.join(vendorDir, `pdfjs-${version}`);

// Remove folders left by older versions.
await mkdir(vendorDir, { recursive: true });
for (const entry of await readdir(vendorDir)) {
  if (entry.startsWith("pdfjs-") && entry !== `pdfjs-${version}`) {
    await rm(path.join(vendorDir, entry), { recursive: true, force: true });
  }
}

await mkdir(target, { recursive: true });
await cp(path.join(pkgDir, "build", "pdf.worker.min.mjs"), path.join(target, "pdf.worker.min.mjs"));
for (const dir of ["standard_fonts", "cmaps", "wasm", "iccs"]) {
  await cp(path.join(pkgDir, dir), path.join(target, dir), { recursive: true });
}

console.log(`copy-pdfjs-assets: pdf.js ${version} -> public/vendor/pdfjs-${version}/`);
