#!/usr/bin/env node
/**
 * Copies the pdf.js, qpdf and Tesseract runtime files into public/vendor/<library>-<version>/ so they are
 * served from our own origin (AGENTS.md: self-host libraries and WASM, no CDNs).
 *
 * Source: the packages pinned by pnpm-lock.yaml, so these files always match the library
 * version. The folder name carries the version, so an upgrade never mixes a cached old file
 * with a new library.
 *
 * pdf.js (pdfjs-dist):
 *   pdf.worker.min.mjs   parses PDFs in a Web Worker
 *   standard_fonts/      the 14 standard PDF fonts, for files that do not embed them
 *   cmaps/               character maps for CJK text
 *   wasm/                JPEG 2000 / JBIG2 image decoders (needs 'wasm-unsafe-eval', already in the CSP)
 *   iccs/                colour profiles
 *
 * qpdf (@neslinesli93/qpdf-wasm, qpdf 12.2.0), used to remove passwords and to compress:
 *   qpdf.wasm            qpdf compiled to WebAssembly
 *   LICENSE, NOTICE      the licences of the wrapper (ISC) and of qpdf (Apache-2.0)
 *
 * Tesseract (tesseract.js, tesseract.js-core, @tesseract.js-data/*), used for OCR:
 *   worker.min.js        runs the engine in a Web Worker
 *   core/                the engine compiled to WebAssembly, for three levels of processor support;
 *                        a browser downloads one of them
 *   lang/                one trained model per installed @tesseract.js-data package; a visitor downloads
 *                        only the languages they choose
 *   LICENSE, NOTICE      Apache-2.0, for the engine and the models
 *
 * public/vendor/ is generated: it is in .gitignore. Runs before `dev` and `build`.
 */
import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pkgDir = path.join(root, "node_modules", "pdfjs-dist");
const qpdfDir = path.join(root, "node_modules", "@neslinesli93", "qpdf-wasm");
const versionOf = async (dir) => JSON.parse(await readFile(path.join(dir, "package.json"), "utf8")).version;
const version = await versionOf(pkgDir);
const qpdfVersion = await versionOf(qpdfDir);
const tesseractDir = path.join(root, "node_modules", "tesseract.js");
const tesseractVersion = await versionOf(tesseractDir);

const vendorDir = path.join(root, "public", "vendor");
const target = path.join(vendorDir, `pdfjs-${version}`);
const qpdfTarget = path.join(vendorDir, `qpdf-${qpdfVersion}`);
const tesseractTarget = path.join(vendorDir, `tesseract-${tesseractVersion}`);

// Remove folders left by older versions.
await mkdir(vendorDir, { recursive: true });
for (const entry of await readdir(vendorDir)) {
  if (/^(pdfjs|qpdf|tesseract)-/.test(entry) && ![target, qpdfTarget, tesseractTarget].includes(path.join(vendorDir, entry))) {
    await rm(path.join(vendorDir, entry), { recursive: true, force: true });
  }
}

await mkdir(target, { recursive: true });
await cp(path.join(pkgDir, "build", "pdf.worker.min.mjs"), path.join(target, "pdf.worker.min.mjs"));
for (const dir of ["standard_fonts", "cmaps", "wasm", "iccs"]) {
  await cp(path.join(pkgDir, dir), path.join(target, dir), { recursive: true });
}

await mkdir(qpdfTarget, { recursive: true });
await cp(path.join(qpdfDir, "dist", "qpdf.wasm"), path.join(qpdfTarget, "qpdf.wasm"));
await cp(path.join(qpdfDir, "LICENSE"), path.join(qpdfTarget, "LICENSE"));
await writeFile(
  path.join(qpdfTarget, "NOTICE"),
  `qpdf.wasm is qpdf (https://github.com/qpdf/qpdf), compiled to WebAssembly and packaged by
https://github.com/neslinesli93/qpdf-wasm (see LICENSE).

Copyright (c) 2005-2021 Jay Berkenbilt
Copyright (c) 2022-2025 Jay Berkenbilt and Manfred Holger

qpdf is licensed under the Apache License, Version 2.0. You may obtain a copy of the License at
https://www.apache.org/licenses/LICENSE-2.0

This software is based in part on the work of the Independent JPEG Group.
`,
);

await mkdir(path.join(tesseractTarget, "core"), { recursive: true });
await mkdir(path.join(tesseractTarget, "lang"), { recursive: true });
await cp(path.join(tesseractDir, "dist", "worker.min.js"), path.join(tesseractTarget, "worker.min.js"));
await cp(path.join(tesseractDir, "LICENSE.md"), path.join(tesseractTarget, "LICENSE"));
for (const build of ["lstm", "simd-lstm", "relaxedsimd-lstm"]) {
  const file = `tesseract-core-${build}.wasm.js`;
  await cp(path.join(root, "node_modules", "tesseract.js-core", file), path.join(tesseractTarget, "core", file));
}
for (const code of await readdir(path.join(root, "node_modules", "@tesseract.js-data"))) {
  const file = `${code}.traineddata.gz`;
  await cp(
    path.join(root, "node_modules", "@tesseract.js-data", code, "4.0.0_best_int", file),
    path.join(tesseractTarget, "lang", file),
  );
}
await writeFile(
  path.join(tesseractTarget, "NOTICE"),
  `worker.min.js is tesseract.js (https://github.com/naptha/tesseract.js).
core/ is Tesseract OCR (https://github.com/tesseract-ocr/tesseract), compiled to WebAssembly by
https://github.com/naptha/tesseract.js-core.
lang/ holds models from https://github.com/tesseract-ocr/tessdata_best, converted to integers and
packaged by https://github.com/naptha/tessdata.

All are licensed under the Apache License, Version 2.0 (see LICENSE).
`,
);

console.log(`copy-pdfjs-assets: pdf.js ${version} -> public/vendor/pdfjs-${version}/`);
console.log(`copy-pdfjs-assets: qpdf ${qpdfVersion} -> public/vendor/qpdf-${qpdfVersion}/`);
console.log(`copy-pdfjs-assets: Tesseract ${tesseractVersion} -> public/vendor/tesseract-${tesseractVersion}/`);
