// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Web Worker that removes a PDF's password, so large files never freeze the page. Started per
 * run by lib/browser/remove-password-client.ts and terminated afterwards, which frees all of its
 * memory, including the password. Its only network request is a same-origin GET for qpdf.wasm.
 */
import createQpdf from "@neslinesli93/qpdf-wasm";
import { version } from "@neslinesli93/qpdf-wasm/package.json";
import { ownBuffer } from "@/lib/pdf/own-buffer";
import { loadQpdf, type Qpdf } from "@/lib/pdf/qpdf";
import { RemovePasswordError, removePassword } from "@/lib/pdf/remove-password";
import {
  isRemovePasswordRequest,
  type RemovePasswordResponse,
  type WorkerRemovePasswordFailure,
} from "@/lib/pdf/remove-password-messages";

// Typed as Worker to avoid pulling the "webworker" lib into a project that uses "dom".
const scope = self as unknown as Worker;
const reply = (message: RemovePasswordResponse, transfer: Transferable[] = []) => scope.postMessage(message, transfer);

/** Copied there by scripts/copy-pdfjs-assets.mjs. */
const WASM_URL = new URL(`/vendor/qpdf-${version}/qpdf.wasm`, self.location.origin).href;

function failureReason(error: unknown): WorkerRemovePasswordFailure {
  if (error instanceof RemovePasswordError) return error.reason;
  // Failed allocations surface as RangeError ("Array buffer allocation failed").
  return error instanceof RangeError ? "memory" : "unknown";
}

scope.addEventListener("message", async ({ data }: MessageEvent<unknown>) => {
  if (!isRemovePasswordRequest(data)) return; // ignore anything that is not ours
  let qpdf: Qpdf;
  try {
    qpdf = await loadQpdf(createQpdf, WASM_URL);
  } catch {
    reply({ type: "error", reason: "load" });
    return;
  }
  try {
    const { bytes, pageCount } = removePassword(qpdf, new Uint8Array(data.file), data.password, {
      onProgress: (done, total) => reply({ type: "progress", done, total }),
    });
    const file = ownBuffer(bytes);
    reply({ type: "done", file, pageCount }, [file]);
  } catch (error) {
    reply({ type: "error", reason: failureReason(error) });
  }
});
