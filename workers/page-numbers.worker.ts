// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Web Worker that adds page numbers to a PDF, so large files never freeze the page. Started per run by
 * lib/browser/page-numbers-client.ts and terminated afterwards, which frees all of its memory.
 * It makes no network requests.
 */
import { ownBuffer } from "@/lib/pdf/own-buffer";
import { PageNumbersError, addPageNumbers } from "@/lib/pdf/page-numbers";
import {
  isPageNumbersRequest,
  type PageNumbersResponse,
  type WorkerPageNumbersFailure,
} from "@/lib/pdf/page-numbers-messages";

// Typed as Worker to avoid pulling the "webworker" lib into a project that uses "dom".
const scope = self as unknown as Worker;
const reply = (message: PageNumbersResponse, transfer: Transferable[] = []) => scope.postMessage(message, transfer);

function failureReason(error: unknown): WorkerPageNumbersFailure {
  if (error instanceof PageNumbersError) return error.reason;
  // Failed allocations surface as RangeError ("Array buffer allocation failed", "Invalid array length").
  return error instanceof RangeError ? "memory" : "unknown";
}

scope.addEventListener("message", async ({ data }: MessageEvent<unknown>) => {
  if (!isPageNumbersRequest(data)) return; // ignore anything that is not ours
  try {
    const { file: source, placement, groups } = data;
    const { bytes, pageCount } = await addPageNumbers(new Uint8Array(source), { placement, groups }, {
      onProgress: (done, total) => reply({ type: "progress", done, total }),
    });
    const file = ownBuffer(bytes);
    reply({ type: "done", file, pageCount }, [file]);
  } catch (error) {
    reply({ type: "error", reason: failureReason(error) });
  }
});
