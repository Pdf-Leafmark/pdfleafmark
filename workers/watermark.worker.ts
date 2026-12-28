// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Web Worker that stamps a watermark on a PDF, so large files never freeze the page. Started per run by
 * lib/browser/watermark-client.ts and terminated afterwards, which frees all of its memory.
 * It makes no network requests.
 */
import { ownBuffer } from "@/lib/pdf/own-buffer";
import { WatermarkError, watermarkPdf } from "@/lib/pdf/watermark";
import { isWatermarkRequest, type WatermarkResponse, type WorkerWatermarkFailure } from "@/lib/pdf/watermark-messages";

// Typed as Worker to avoid pulling the "webworker" lib into a project that uses "dom".
const scope = self as unknown as Worker;
const reply = (message: WatermarkResponse, transfer: Transferable[] = []) => scope.postMessage(message, transfer);

function failureReason(error: unknown): WorkerWatermarkFailure {
  if (error instanceof WatermarkError) return error.reason;
  // Failed allocations surface as RangeError ("Array buffer allocation failed", "Invalid array length").
  return error instanceof RangeError ? "memory" : "unknown";
}

scope.addEventListener("message", async ({ data }: MessageEvent<unknown>) => {
  if (!isWatermarkRequest(data)) return; // ignore anything that is not ours
  try {
    const { file: source, png, placement, opacity, pages } = data;
    const settings = { placement, opacity, pages };
    const { bytes, pageCount } = await watermarkPdf(new Uint8Array(source), new Uint8Array(png), settings, {
      onProgress: (done, total) => reply({ type: "progress", done, total }),
    });
    const file = ownBuffer(bytes);
    reply({ type: "done", file, pageCount }, [file]);
  } catch (error) {
    reply({ type: "error", reason: failureReason(error) });
  }
});
