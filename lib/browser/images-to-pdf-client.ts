// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Makes PDFs from images in a dedicated Web Worker (workers/images-to-pdf.worker.ts), in the browser only.
 * The worker's lifecycle (timeout, cancel, terminate) lives in worker-run.ts.
 */
import {
  isImagesToPdfResponse,
  type ImagesToPdfRequest,
  type ImagesToPdfResponse,
  type WorkerImagesToPdfFailure,
} from "@/lib/pdf/images-to-pdf-messages";
import type { ImageShape } from "@/lib/pdf/images-to-pdf-plan";
import type { ImageType } from "@/lib/pdf/image-type";
import { maxPixels } from "./canvas-limit";
import { redrawOnPage } from "./open-image";
import { canReencode } from "./reencode-jpeg";
import { runInWorker, type RunFailure, type WorkerRun } from "./worker-run";

/** Hundreds of large photos take minutes on a phone. */
const TIMEOUT_MS = 15 * 60_000;

export class ImagesToPdfRunError extends Error {
  constructor(
    readonly reason: WorkerImagesToPdfFailure | RunFailure,
    readonly imageIndex?: number,
  ) {
    super(`Images to PDF failed: ${reason}`);
    this.name = "ImagesToPdfRunError";
  }
}

export interface ImageToAdd extends ImageShape {
  file: File;
  type: ImageType;
}

export type ImagesToPdfJob = Pick<ImagesToPdfRequest, "layout" | "small" | "names"> & { images: readonly ImageToAdd[] };

async function prepareImage({ file, type, width, height, rotation, crop }: ImageToAdd, limit: number) {
  const asIs = crop === null && (type === "image/jpeg" || type === "image/png");
  // Safari reads HEIC photos on a page, but not in every version of its Web Workers.
  if (asIs || (canReencode() && type !== "image/heic")) return { width, height, rotation, crop, file: await file.arrayBuffer() };
  const drawn = await redrawOnPage(file, type, crop, limit);
  return { ...drawn, rotation, crop: null, file: await drawn.file.arrayBuffer() };
}

/** @param onProgress Receives a fraction from 0 to 1. */
export function runImagesToPdf(
  { images, layout, small, names }: ImagesToPdfJob,
  onProgress: (fraction: number) => void,
): WorkerRun<{ blob: Blob; pageCount: number }> {
  return runInWorker<ImagesToPdfResponse, { blob: Blob; pageCount: number }>({
    // The literal new URL(...) lets the bundler find and emit the worker file.
    createWorker: () => new Worker(new URL("../../workers/images-to-pdf.worker.ts", import.meta.url), { type: "module" }),
    prepare: async () => {
      const limit = maxPixels();
      const prepared: ImagesToPdfRequest["images"] = [];
      // One at a time, because a decoded photo takes a lot of memory.
      for (const image of images) prepared.push(await prepareImage(image, limit));
      const request: ImagesToPdfRequest = { type: "images-to-pdf", images: prepared, layout, small, names, maxPixels: limit };
      return { request, transfer: prepared.map(({ file }) => file) };
    },
    isResponse: isImagesToPdfResponse,
    onMessage: (message) => {
      if (message.type === "error") return { error: new ImagesToPdfRunError(message.reason, message.imageIndex) };
      if (message.type === "progress") {
        onProgress(message.done / message.total);
        return undefined;
      }
      const type = names ? "application/zip" : "application/pdf";
      return { value: { blob: new Blob(message.pieces, { type }), pageCount: message.pageCount } };
    },
    makeError: (reason) => new ImagesToPdfRunError(reason),
    timeoutMs: TIMEOUT_MS,
  });
}
