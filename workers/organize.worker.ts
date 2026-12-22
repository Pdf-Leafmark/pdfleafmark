// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Web Worker that builds the organized PDF, so large files never freeze the page. Started per
 * run by lib/browser/organize-client.ts and terminated afterwards, which frees all of its memory.
 * It makes no network requests.
 */
import { OrganizeError, organizePdf } from "@/lib/pdf/organize";
import { isOrganizeRequest, type OrganizeResponse } from "@/lib/pdf/organize-messages";
import { ownBuffer } from "@/lib/pdf/own-buffer";

// Typed as Worker to avoid pulling the "webworker" lib into a project that uses "dom".
const scope = self as unknown as Worker;

function reply(message: OrganizeResponse, transfer: Transferable[] = []) {
  scope.postMessage(message, transfer);
}

scope.addEventListener("message", async (event: MessageEvent<unknown>) => {
  if (!isOrganizeRequest(event.data)) return; // ignore anything that is not ours
  const { file, pages } = event.data;

  try {
    const result = await organizePdf(new Uint8Array(file), pages, {
      onProgress: (done, total) => reply({ type: "progress", done, total }),
    });
    const buffer = ownBuffer(result.bytes);
    reply(
      { type: "done", file: buffer, pageCount: result.pageCount, sourcePageCount: result.sourcePageCount },
      [buffer],
    );
  } catch (error) {
    if (error instanceof OrganizeError) {
      reply({ type: "error", reason: error.reason });
    } else {
      // Failed allocations surface as RangeError ("Array buffer allocation failed", "Invalid array length").
      reply({ type: "error", reason: error instanceof RangeError ? "memory" : "unknown" });
    }
  }
});
