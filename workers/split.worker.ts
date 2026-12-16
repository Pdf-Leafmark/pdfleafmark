/**
 * Web Worker that splits a PDF (and optionally zips the results), so large files never freeze
 * the page. Started per split by lib/browser/split-client.ts and terminated afterwards, which
 * frees all of its memory. It makes no network requests.
 */
import { SplitError, splitPdf } from "@/lib/pdf/split";
import { isSplitRequest, type SplitResponse } from "@/lib/pdf/split-messages";
import { zipFiles } from "@/lib/pdf/zip";

// Typed as Worker to avoid pulling the "webworker" lib into a project that uses "dom".
const scope = self as unknown as Worker;

function reply(message: SplitResponse, transfer: Transferable[] = []) {
  scope.postMessage(message, transfer);
}

/** An ArrayBuffer of exactly the bytes' length, without copying when possible. */
function ownBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
    ? (bytes.buffer as ArrayBuffer)
    : bytes.slice().buffer;
}

scope.addEventListener("message", async (event: MessageEvent<unknown>) => {
  if (!isSplitRequest(event.data)) return; // ignore anything that is not ours
  const { file, groups, zipNames } = event.data;

  try {
    // One step per output, plus one for the ZIP.
    const total = groups.length + (zipNames ? 1 : 0);
    const { parts, sourcePageCount } = await splitPdf(new Uint8Array(file), groups, {
      onProgress: (done) => reply({ type: "progress", done, total }),
    });

    let zip: ArrayBuffer | null = null;
    if (zipNames) {
      zip = ownBuffer(zipFiles(parts.map((bytes, i) => ({ name: zipNames[i], bytes }))));
      reply({ type: "progress", done: total, total });
    }

    const buffers = parts.map(ownBuffer);
    reply({ type: "done", parts: buffers, zip, sourcePageCount }, zip ? [...buffers, zip] : buffers);
  } catch (error) {
    if (error instanceof SplitError) {
      reply({ type: "error", reason: error.reason });
    } else {
      // Failed allocations surface as RangeError ("Array buffer allocation failed", "Invalid array length").
      reply({ type: "error", reason: error instanceof RangeError ? "memory" : "unknown" });
    }
  }
});
