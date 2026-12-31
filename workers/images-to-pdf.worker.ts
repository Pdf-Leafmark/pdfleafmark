// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Web Worker that makes a PDF from images, so large photos never freeze the page. Started per run by
 * lib/browser/images-to-pdf-client.ts and terminated afterwards, which frees all of its memory. It
 * makes no network requests.
 */
import { redrawImage } from "@/lib/browser/reencode-jpeg";
import { ImagesToPdfError, imagesToPdf } from "@/lib/pdf/images-to-pdf";
import { isImagesToPdfRequest, type ImagesToPdfResponse } from "@/lib/pdf/images-to-pdf-messages";
import { ownBuffer } from "@/lib/pdf/own-buffer";

// Typed as Worker to avoid pulling the "webworker" lib into a project that uses "dom".
const scope = self as unknown as Worker;
const reply = (message: ImagesToPdfResponse, transfer: Transferable[] = []) => scope.postMessage(message, transfer);

scope.addEventListener("message", async ({ data }: MessageEvent<unknown>) => {
  if (!isImagesToPdfRequest(data)) return; // ignore anything that is not ours

  try {
    const images = data.images.map((image) => ({ ...image, file: new Uint8Array(image.file) }));
    const result = await imagesToPdf(images, data, redrawImage, (done, total) => reply({ type: "progress", done, total }));
    const pieces = result.pieces.map(ownBuffer);
    reply({ type: "done", pieces, pageCount: result.pageCount }, pieces);
  } catch (error) {
    if (error instanceof ImagesToPdfError) reply({ type: "error", reason: error.reason, imageIndex: error.imageIndex });
    // Failed allocations surface as RangeError.
    else reply({ type: "error", reason: error instanceof RangeError ? "memory" : "unknown" });
  }
});
