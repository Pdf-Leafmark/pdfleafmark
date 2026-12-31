// SPDX-License-Identifier: AGPL-3.0-only
/** Opens image files with the browser's own decoder, in the browser only. Nothing is sent anywhere. */
import { imageType, type ImageType } from "@/lib/pdf/image-type";
import { FULL_CROP, type Crop } from "@/lib/pdf/images-to-pdf-plan";
import type { Box } from "@/lib/pdf/page-geometry";
import { context2d, makeCanvas } from "./watermark-image";

/** Decoding takes 4 bytes for each pixel, so more than this can crash the tab. */
const MAX_IMAGE_PIXELS = 100_000_000;

/** Longest side of the preview. It is also shown in the crop window, on sharp screens. */
const PREVIEW_SIDE = 800;

export type OpenFailure =
  /** A HEIC photo in a browser that can't read those. */
  | "heic"
  /** Too many pixels. */
  | "large"
  /** Damaged, or not an image. */
  | "invalid";

export class OpenImageError extends Error {
  constructor(readonly reason: OpenFailure) {
    super(`Opening the image failed: ${reason}`);
    this.name = "OpenImageError";
  }
}

export interface OpenedImage {
  /** Size in pixels, with photos turned upright. */
  width: number;
  height: number;
  type: ImageType;
  /** A small JPEG of it on white. */
  preview: Blob;
}

/** Rejects with an OpenImageError. */
export async function openImage(file: Blob): Promise<OpenedImage> {
  const type = await typeOf(file);
  if (!type) throw new OpenImageError("invalid");
  try {
    return await withImage(file, type, async (image) => {
      const { naturalWidth: width, naturalHeight: height } = image;
      const scale = Math.min(1, PREVIEW_SIDE / Math.max(width, height));
      const preview = await draw(image, { x: 0, y: 0, width, height }, scale, "image/jpeg", 0.85);
      return { width, height, type, preview: preview.file };
    });
  } catch (error) {
    if (error instanceof OpenImageError && error.reason === "large") throw error;
    throw new OpenImageError(type === "image/heic" ? "heic" : "invalid");
  }
}

export interface RedrawnImage {
  file: Blob;
  width: number;
  height: number;
}

/**
 * Draws the kept part of an image on the page, for browsers whose Web Workers can't: a PNG for images
 * saved without loss, otherwise a JPEG in high quality.
 */
export async function redrawOnPage(file: Blob, type: ImageType, crop: Crop | null, maxPixels: number): Promise<RedrawnImage> {
  return withImage(file, type, async (image) => {
    const { left, top, right, bottom } = crop ?? FULL_CROP;
    const { naturalWidth, naturalHeight } = image;
    const part = {
      x: Math.round(left * naturalWidth),
      y: Math.round(top * naturalHeight),
      width: Math.max(1, Math.round((right - left) * naturalWidth)),
      height: Math.max(1, Math.round((bottom - top) * naturalHeight)),
    };
    const scale = Math.min(1, Math.sqrt(maxPixels / (part.width * part.height)));
    const format = ["image/png", "image/gif", "image/bmp"].includes(type) ? "image/png" : "image/jpeg";
    return draw(image, part, scale, format, 0.95);
  });
}

const typeOf = async (file: Blob) => imageType(new Uint8Array(await file.slice(0, 64).arrayBuffer()));

async function withImage<T>(file: Blob, type: ImageType, read: (image: HTMLImageElement) => Promise<T>): Promise<T> {
  // The type comes from the content, because names can be wrong.
  const url = URL.createObjectURL(file.slice(0, file.size, type));
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new OpenImageError("invalid"));
      image.src = url;
    });
    // Browsers know the size before they decode all pixels.
    const pixels = image.naturalWidth * image.naturalHeight;
    if (pixels > MAX_IMAGE_PIXELS) throw new OpenImageError("large");
    if (pixels === 0) throw new OpenImageError("invalid");
    await image.decode();
    return await read(image);
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function draw(image: HTMLImageElement, part: Box, scale: number, format: string, quality: number): Promise<RedrawnImage> {
  const width = Math.max(1, Math.floor(part.width * scale));
  const height = Math.max(1, Math.floor(part.height * scale));
  const canvas = makeCanvas(width, height);
  const context = context2d(canvas);
  context.imageSmoothingQuality = "high";
  context.fillStyle = "#fff";
  context.fillRect(0, 0, width, height);
  context.drawImage(image, part.x, part.y, part.width, part.height, 0, 0, width, height);
  try {
    const file = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new OpenImageError("invalid"))), format, quality),
    );
    return { file, width, height };
  } finally {
    // Release the canvas memory right away (matters on iOS Safari).
    canvas.width = 0;
    canvas.height = 0;
  }
}
