// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Turns the pages of a PDF into images, in the browser only. Import with `await import(...)` so
 * pdf.js stays out of the initial page bundle.
 *
 * pdf.js reads the file in a Web Worker of its own and draws one page at a time on a canvas. Each
 * image is saved as a Blob, which browsers can keep outside the page's memory, before the next page
 * is drawn. The file and its images are never sent anywhere.
 */
import { makeGrey, withDpi } from "@/lib/pdf/image-bytes";
import { longImageSize, pageImageSize, type ImageFormat, type Resolution } from "@/lib/pdf/image-plan";
import type { PageSize } from "@/lib/pdf/rotate-plan";
import { zipInSteps } from "@/lib/pdf/zip";
import { ThumbnailError, freeCanvas, newCanvas, openPreview, type PdfPreview, type ThumbnailFailure } from "./pdf-thumbnail";
import type { WorkerRun } from "./worker-run";

/** A detailed page at 300 dpi takes a few seconds on a phone. */
const PAGE_TIMEOUT_MS = 60_000;

/** ZIP files made here can't be larger than 4 GB, and browsers struggle long before. */
const MAX_TOTAL_BYTES = 2 * 1024 ** 3;

/** Most pixels turned grey at once, to keep the extra memory small. */
const GREY_BAND_PIXELS = 4_000_000;

export type ImagesFailure = Exclude<ThumbnailFailure, "password" | "certificate"> | "encrypted" | "cancelled" | "unknown";

export class ImagesRunError extends Error {
  constructor(readonly reason: ImagesFailure) {
    super(`Making images failed: ${reason}`);
    this.name = "ImagesRunError";
  }
}

export interface ImagesJob {
  /** 0-based pages, each once. */
  indices: readonly number[];
  /** One name per page, or a single name to put all pages in one long image. */
  names: readonly string[];
  long: boolean;
  format: ImageFormat;
  /** 1-100, for JPG. */
  quality: number;
  resolution: Resolution;
  grey: boolean;
  /** PNG only. */
  transparent: boolean;
  maxPixels: number;
}

export interface PageImage {
  name: string;
  blob: Blob;
  width: number;
  height: number;
  /** A small PNG of the image. */
  preview: Blob;
}

export interface ImagesResult {
  images: PageImage[];
  /** Every image in one file, if there are several. */
  zip: Blob | null;
}

export function runPageImages(file: Blob, job: ImagesJob, onProgress: (done: number) => void): WorkerRun<ImagesResult> {
  let ended = false;
  let destroy = () => {};
  let stop: (error: ImagesRunError) => void = () => {};
  const stopped = new Promise<never>((_, reject) => {
    stop = reject;
  });

  async function make(): Promise<ImagesResult> {
    const preview = await openPreview(file, { ownWorker: true, timeoutMs: PAGE_TIMEOUT_MS });
    destroy = preview.destroy;
    if (ended) {
      destroy();
      throw new ImagesRunError("cancelled");
    }
    const sizes = await preview.pageSizes();
    const pages = job.indices.map((index) => {
      const size = sizes[index];
      if (!size) throw new ImagesRunError("invalid");
      return { index, size };
    });
    const report = (done: number) => {
      // The next step would only be thrown away.
      if (ended) throw new ImagesRunError("cancelled");
      onProgress(done);
    };
    return job.long ? makeLongImage(preview, pages, job, report) : makePageImages(preview, pages, job, report);
  }

  const result = Promise.race([make(), stopped])
    .catch((error: unknown) => {
      throw new ImagesRunError(failureOf(error));
    })
    .finally(() => {
      ended = true;
      destroy();
    });
  return { result, cancel: () => stop(new ImagesRunError("cancelled")) };
}

type Pages = readonly { index: number; size: PageSize }[];

async function makePageImages(preview: PdfPreview, pages: Pages, job: ImagesJob, report: (done: number) => void): Promise<ImagesResult> {
  const { names, format, resolution, transparent, maxPixels } = job;
  const images: PageImage[] = [];
  const pieces: Blob[] = [];
  // Blobs, so the ZIP does not have to be in the page's memory while it grows.
  const zip = pages.length > 1 ? zipInSteps((piece) => pieces.push(new Blob([piece as Uint8Array<ArrayBuffer>]))) : null;
  let total = 0;

  for (const [done, { index, size }] of pages.entries()) {
    const { width, height, scale } = pageImageSize(size, resolution, maxPixels);
    const canvas = await preview.drawPage(index, { width, height, scale, transparent });
    const picture = await finish(canvas, job, pages.length > 1 ? LIST_PREVIEW : LARGE_PREVIEW);
    const bytes = withDpi(new Uint8Array(await picture.blob.arrayBuffer()), format, scale * 72);
    total += bytes.length;
    if (total > MAX_TOTAL_BYTES) throw new ImagesRunError("memory");
    zip?.add({ name: names[done], bytes });
    const blob = new Blob([bytes as Uint8Array<ArrayBuffer>], { type: picture.blob.type });
    images.push({ name: names[done], blob, preview: picture.preview, width, height });
    report(done + 1);
  }
  zip?.finish();
  return { images, zip: zip && new Blob(pieces, { type: "application/zip" }) };
}

async function makeLongImage(preview: PdfPreview, pages: Pages, job: ImagesJob, report: (done: number) => void): Promise<ImagesResult> {
  const { width, height, parts, fits } = longImageSize(pages.map(({ size }) => size), job.resolution, job.maxPixels);
  if (fits < pages.length) throw new ImagesRunError("memory");
  const { canvas, context } = newCanvas(width, height);
  try {
    for (const [done, { index }] of pages.entries()) {
      const { top, ...part } = parts[done];
      const page = await preview.drawPage(index, { ...part, transparent: job.transparent });
      context.drawImage(page, 0, top);
      freeCanvas(page);
      report(done + 1);
    }
  } catch (error) {
    freeCanvas(canvas);
    throw error;
  }
  return { images: [{ name: job.names[0], width, height, ...(await finish(canvas, job, LARGE_PREVIEW)) }], zip: null };
}

/** Largest size of the preview, in pixels. */
const LIST_PREVIEW = { width: 88, height: 116 };
const LARGE_PREVIEW = { width: 480, height: Infinity };

/** Turns a drawn page into a file and a small preview, and frees the canvas. */
async function finish(canvas: HTMLCanvasElement, { format, quality, grey }: ImagesJob, limit: typeof LIST_PREVIEW) {
  try {
    if (grey) greyOut(canvas);
    const preview = await shrink(canvas, limit);
    return { preview, blob: await encode(canvas, format === "png" ? "image/png" : "image/jpeg", quality / 100) };
  } finally {
    freeCanvas(canvas);
  }
}

function greyOut(canvas: HTMLCanvasElement) {
  const context = canvas.getContext("2d")!;
  const rows = Math.max(1, Math.floor(GREY_BAND_PIXELS / canvas.width));
  for (let top = 0; top < canvas.height; top += rows) {
    const band = context.getImageData(0, top, canvas.width, Math.min(rows, canvas.height - top));
    makeGrey(band.data);
    context.putImageData(band, 0, top);
  }
}

async function shrink(source: HTMLCanvasElement, limit: typeof LIST_PREVIEW): Promise<Blob> {
  const scale = Math.min(1, limit.width / source.width, limit.height / source.height);
  const { canvas, context } = newCanvas(Math.max(1, Math.round(source.width * scale)), Math.max(1, Math.round(source.height * scale)));
  context.imageSmoothingQuality = "high";
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  try {
    return await encode(canvas, "image/png");
  } finally {
    freeCanvas(canvas);
  }
}

function encode(canvas: HTMLCanvasElement, type: "image/png" | "image/jpeg", quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) =>
    // Browsers give null when a canvas is too large for them.
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new ImagesRunError("memory"))), type, quality),
  );
}

/** Puts an image on the clipboard. Must be called right from a click. Browsers only take PNG, so a JPG is changed first. */
export async function copyImage(blob: Blob): Promise<void> {
  // Safari allows this only if the item is made at once, so it gets a promise.
  const png = blob.type === "image/png" ? blob : toPng(blob);
  await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
}

async function toPng(blob: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(blob);
  const { canvas, context } = newCanvas(bitmap.width, bitmap.height);
  context.drawImage(bitmap, 0, 0);
  bitmap.close();
  try {
    return await encode(canvas, "image/png");
  } finally {
    freeCanvas(canvas);
  }
}

function failureOf(error: unknown): ImagesFailure {
  if (error instanceof ImagesRunError) return error.reason;
  if (error instanceof ThumbnailError) {
    return error.reason === "password" || error.reason === "certificate" ? "encrypted" : error.reason;
  }
  return error instanceof RangeError ? "memory" : "unknown";
}
