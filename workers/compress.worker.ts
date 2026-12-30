// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Web Worker that makes a PDF smaller, or packs the results into a ZIP, so large files never
 * freeze the page. Started per file by lib/browser/compress-client.ts and terminated afterwards,
 * which frees all of its memory. Its only network request is a same-origin GET for qpdf.wasm.
 */
import createQpdf from "@neslinesli93/qpdf-wasm";
import { version } from "@neslinesli93/qpdf-wasm/package.json";
import { reencodeJpeg } from "@/lib/browser/reencode-jpeg";
import { CompressError, compressPdf } from "@/lib/pdf/compress";
import {
  isCompressRequest,
  isZipRequest,
  type CompressRequest,
  type CompressResponse,
  type WorkerCompressFailure,
  type ZipRequest,
} from "@/lib/pdf/compress-messages";
import { ownBuffer } from "@/lib/pdf/own-buffer";
import { loadQpdf, type Qpdf } from "@/lib/pdf/qpdf";
import { zipFiles } from "@/lib/pdf/zip";

// Typed as Worker to avoid pulling the "webworker" lib into a project that uses "dom".
const scope = self as unknown as Worker;
const reply = (message: CompressResponse, transfer: Transferable[] = []) => scope.postMessage(message, transfer);

/** Copied there by scripts/copy-pdfjs-assets.mjs. */
const WASM_URL = new URL(`/vendor/qpdf-${version}/qpdf.wasm`, self.location.origin).href;

function failureReason(error: unknown): WorkerCompressFailure {
  if (error instanceof CompressError) return error.reason;
  // Failed allocations surface as RangeError, or as RuntimeError inside WebAssembly.
  return error instanceof RangeError || error instanceof WebAssembly.RuntimeError ? "memory" : "unknown";
}

async function compress({ file, options }: CompressRequest) {
  let qpdf: Qpdf;
  try {
    qpdf = await loadQpdf(createQpdf, WASM_URL);
  } catch {
    reply({ type: "error", reason: "load" });
    return;
  }
  const { bytes, pageCount } = await compressPdf(qpdf, new Uint8Array(file), options, reencodeJpeg, (fraction) =>
    reply({ type: "progress", done: Math.round(fraction * 100), total: 100 }),
  );
  const result = bytes && ownBuffer(bytes);
  reply({ type: "done", file: result, pageCount }, result ? [result] : []);
}

function zip({ files }: ZipRequest) {
  const result = ownBuffer(zipFiles(files.map(({ name, file }) => ({ name, bytes: new Uint8Array(file) }))));
  reply({ type: "zipped", file: result }, [result]);
}

scope.addEventListener("message", async ({ data }: MessageEvent<unknown>) => {
  try {
    if (isCompressRequest(data)) await compress(data);
    else if (isZipRequest(data)) zip(data);
    // Anything else is not ours, so it is ignored.
  } catch (error) {
    reply({ type: "error", reason: failureReason(error) });
  }
});
