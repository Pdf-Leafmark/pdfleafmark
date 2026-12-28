// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Makes the watermark picture, in the browser only: text drawn on a canvas, or an image file
 * decoded and drawn again. Both become a PNG that the preview shows and the worker stamps.
 *
 * Drawing text here lets the browser handle every language and font. Drawing image files again
 * limits their size and drops hidden details such as where a photo was taken.
 */

/** Longest side of the picture in the saved PDF: about 300 dpi across an A4 page. */
export const FULL_SIDE = 2000;

/** Most pixels an image file may have. Decoding takes 4 bytes for each, which phones can't spare. */
const MAX_IMAGE_PIXELS = 50_000_000;

export interface MarkPicture {
  /** A PNG. */
  blob: Blob;
  /** Width divided by height. */
  aspect: number;
}

export interface TextLook {
  text: string;
  /** CSS font-family value. */
  family: string;
  weight: number;
  /** "#rrggbb" */
  color: string;
}

/** Loads the font for a text. False if it could not be downloaded; a standard font is used then. */
export async function loadMarkFont({ text, family, weight }: TextLook): Promise<boolean> {
  try {
    await document.fonts.load(`${weight} 100px ${family}`, text);
    return true;
  } catch {
    return false;
  }
}

/** Draws text cropped to its visible shape. Load the font first with `loadMarkFont`. */
export function drawTextMark({ text, family, weight, color }: TextLook, longestSide: number): Promise<MarkPicture> {
  const measureAt = 200;
  const font = (size: number) => `${weight} ${size}px ${family}, sans-serif`;
  const probe = context2d(document.createElement("canvas"));
  probe.font = font(measureAt);
  probe.textAlign = "left";
  const box = probe.measureText(text);
  const width = Math.max(1, box.actualBoundingBoxLeft + box.actualBoundingBoxRight);
  const height = Math.max(1, box.actualBoundingBoxAscent + box.actualBoundingBoxDescent);
  const scale = longestSide / Math.max(width, height);

  // A little space, so smoothed edges are not cut off.
  const pad = Math.ceil(longestSide / 200);
  const canvas = makeCanvas(width * scale + 2 * pad, height * scale + 2 * pad);
  const context = context2d(canvas);
  context.font = font(measureAt * scale);
  context.textAlign = "left";
  context.fillStyle = color;
  context.fillText(text, box.actualBoundingBoxLeft * scale + pad, box.actualBoundingBoxAscent * scale + pad);
  return toPicture(canvas);
}

/** Reads a PNG or JPG file. Rejects if the browser can't decode it or it has too many pixels. */
export async function readImageMark(file: Blob): Promise<MarkPicture> {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const { naturalWidth: width, naturalHeight: height } = image;
    if (width === 0 || height === 0 || width * height > MAX_IMAGE_PIXELS) throw new Error("Unsupported image size");
    const scale = Math.min(1, FULL_SIDE / Math.max(width, height));
    const canvas = makeCanvas(width * scale, height * scale);
    // Follows the photo's own orientation.
    context2d(canvas).drawImage(image, 0, 0, canvas.width, canvas.height);
    return await toPicture(canvas);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function makeCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  return canvas;
}

export function context2d(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const context = canvas.getContext("2d");
  if (!context) throw new Error("No canvas available");
  return context;
}

export async function toPicture(canvas: HTMLCanvasElement): Promise<MarkPicture> {
  const aspect = canvas.width / canvas.height;
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("toBlob failed"))), "image/png"),
  );
  // Release the canvas memory right away (matters on iOS Safari).
  canvas.width = 0;
  canvas.height = 0;
  return { blob, aspect };
}
