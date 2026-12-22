/**
 * Web Worker that merges PDFs, so large files never freeze the page.
 * Started per merge by lib/browser/merge-client.ts and terminated afterwards, which frees all
 * of its memory. It makes no network requests.
 */
import { MergeError, mergePdfs } from "@/lib/pdf/merge";
import { isMergeRequest, type MergeResponse } from "@/lib/pdf/merge-messages";
import { ownBuffer } from "@/lib/pdf/own-buffer";

// Typed as Worker to avoid pulling the "webworker" lib into a project that uses "dom".
const scope = self as unknown as Worker;

function reply(message: MergeResponse, transfer: Transferable[] = []) {
  scope.postMessage(message, transfer);
}

scope.addEventListener("message", async (event: MessageEvent<unknown>) => {
  if (!isMergeRequest(event.data)) return; // ignore anything that is not ours

  try {
    const inputs = event.data.files.map((buffer) => new Uint8Array(buffer));
    const { bytes, pageCount } = await mergePdfs(inputs, {
      onProgress: (done, total) => reply({ type: "progress", done, total }),
    });
    const pdf = ownBuffer(bytes);
    reply({ type: "done", pdf, pageCount }, [pdf]);
  } catch (error) {
    if (error instanceof MergeError) {
      reply({ type: "error", reason: error.reason, fileIndex: error.fileIndex });
    } else {
      // Failed allocations surface as RangeError ("Array buffer allocation failed", "Invalid array length").
      reply({ type: "error", reason: error instanceof RangeError ? "memory" : "unknown" });
    }
  }
});
