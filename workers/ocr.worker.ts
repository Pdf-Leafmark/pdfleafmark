// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Web Worker that adds the text found by OCR to a PDF, so large files never freeze the page. The
 * reading itself happens in Tesseract's own worker. Started per run by lib/browser/ocr-client.ts
 * and terminated afterwards, which frees all of its memory. It makes no network requests.
 */
import { OcrLayerError, addOcrLayer } from "@/lib/pdf/ocr-layer";
import { isOcrRequest, type OcrResponse, type WorkerOcrFailure } from "@/lib/pdf/ocr-messages";
import { ownBuffer } from "@/lib/pdf/own-buffer";

// Typed as Worker to avoid pulling the "webworker" lib into a project that uses "dom".
const scope = self as unknown as Worker;
const reply = (message: OcrResponse, transfer: Transferable[] = []) => scope.postMessage(message, transfer);

function failureReason(error: unknown): WorkerOcrFailure {
  if (error instanceof OcrLayerError) return error.reason;
  // Failed allocations surface as RangeError ("Array buffer allocation failed", "Invalid array length").
  return error instanceof RangeError ? "memory" : "unknown";
}

scope.addEventListener("message", async ({ data }: MessageEvent<unknown>) => {
  if (!isOcrRequest(data)) return; // ignore anything that is not ours
  try {
    const { bytes, pageCount } = await addOcrLayer(new Uint8Array(data.file), data.pages, {
      onProgress: (done, total) => reply({ type: "progress", done, total }),
    });
    const file = ownBuffer(bytes);
    reply({ type: "done", file, pageCount }, [file]);
  } catch (error) {
    reply({ type: "error", reason: failureReason(error) });
  }
});
