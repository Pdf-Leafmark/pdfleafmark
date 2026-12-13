/**
 * Web Worker that merges PDFs, so large files never freeze the page.
 * Started per merge by lib/browser/merge-client.ts and terminated afterwards, which frees all
 * of its memory. It makes no network requests.
 */
import { MergeError, mergePdfs } from "@/lib/pdf/merge";
import { isMergeRequest, type MergeResponse } from "@/lib/pdf/merge-messages";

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
    // Hand over an ArrayBuffer of exactly the output's length, without copying when possible.
    const pdf =
      bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
        ? (bytes.buffer as ArrayBuffer)
        : bytes.slice().buffer;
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
