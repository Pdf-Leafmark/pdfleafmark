// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Web Worker that turns a PDF's pages, so large files never freeze the page. Started per run by
 * lib/browser/rotate-client.ts and terminated afterwards, which frees all of its memory.
 * It makes no network requests.
 */
import { ownBuffer } from "@/lib/pdf/own-buffer";
import { RotateError, rotatePdf } from "@/lib/pdf/rotate";
import { isRotateRequest, type RotateResponse, type WorkerRotateFailure } from "@/lib/pdf/rotate-messages";

// Typed as Worker to avoid pulling the "webworker" lib into a project that uses "dom".
const scope = self as unknown as Worker;
const reply = (message: RotateResponse, transfer: Transferable[] = []) => scope.postMessage(message, transfer);

function failureReason(error: unknown): WorkerRotateFailure {
  if (error instanceof RotateError) return error.reason;
  // Failed allocations surface as RangeError ("Array buffer allocation failed", "Invalid array length").
  return error instanceof RangeError ? "memory" : "unknown";
}

scope.addEventListener("message", async ({ data }: MessageEvent<unknown>) => {
  if (!isRotateRequest(data)) return; // ignore anything that is not ours
  try {
    const { bytes, pageCount } = await rotatePdf(new Uint8Array(data.file), data.rotations, {
      onProgress: (done, total) => reply({ type: "progress", done, total }),
    });
    const file = ownBuffer(bytes);
    reply({ type: "done", file, pageCount }, [file]);
  } catch (error) {
    reply({ type: "error", reason: failureReason(error) });
  }
});
