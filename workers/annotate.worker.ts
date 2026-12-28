// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Web Worker that adds annotations to a PDF, so large files never freeze the page. Started per run by
 * lib/browser/annotate-client.ts and terminated afterwards, which frees all of its memory.
 * It makes no network requests.
 */
import { AnnotateError, annotatePdf } from "@/lib/pdf/annotate";
import { isAnnotateRequest, type AnnotateResponse, type WorkerAnnotateFailure } from "@/lib/pdf/annotate-messages";
import { ownBuffer } from "@/lib/pdf/own-buffer";

// Typed as Worker to avoid pulling the "webworker" lib into a project that uses "dom".
const scope = self as unknown as Worker;
const reply = (message: AnnotateResponse, transfer: Transferable[] = []) => scope.postMessage(message, transfer);

function failureReason(error: unknown): WorkerAnnotateFailure {
  if (error instanceof AnnotateError) return error.reason;
  // Failed allocations surface as RangeError ("Array buffer allocation failed", "Invalid array length").
  return error instanceof RangeError ? "memory" : "unknown";
}

scope.addEventListener("message", async ({ data }: MessageEvent<unknown>) => {
  if (!isAnnotateRequest(data)) return; // ignore anything that is not ours
  try {
    const pictures = data.pictures.map((picture) => new Uint8Array(picture));
    const { bytes, pageCount } = await annotatePdf(new Uint8Array(data.file), pictures, data.pages, {
      onProgress: (done, total) => reply({ type: "progress", done, total }),
    });
    const file = ownBuffer(bytes);
    reply({ type: "done", file, pageCount }, [file]);
  } catch (error) {
    reply({ type: "error", reason: failureReason(error) });
  }
});
