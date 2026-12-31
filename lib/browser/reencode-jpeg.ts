// SPDX-License-Identifier: AGPL-3.0-only
/** Saves images again with the browser's own decoder and encoder. Runs in the compress and images-to-pdf Web Workers. */
import type { Reencode } from "@/lib/pdf/compress-images";
import type { Redraw } from "@/lib/pdf/images-to-pdf";

/** Safari can do this since version 16.4. */
export const canReencode = () => typeof OffscreenCanvas === "function" && "convertToBlob" in OffscreenCanvas.prototype;

function draw(source: CanvasImageSource, width: number, height: number) {
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) throw new Error("No canvas available");
  context.imageSmoothingQuality = "high";
  // The paper under see-through images.
  context.fillStyle = "#fff";
  context.fillRect(0, 0, width, height);
  context.drawImage(source, 0, 0, width, height);
  return { canvas, context };
}

/** Draws in halves, because some browsers skip pixels when they shrink a lot at once. */
function drawInSteps(image: ImageBitmap, width: number, height: number) {
  let source: ImageBitmap | OffscreenCanvas = image;
  while (source.width > width * 2 && source.height > height * 2) {
    source = draw(source, Math.ceil(source.width / 2), Math.ceil(source.height / 2)).canvas;
  }
  return draw(source, width, height);
}

export const reencodeJpeg: Reencode = async ({ jpeg, width, height, quality, grayscale }) => {
  let bitmap: ImageBitmap | undefined;
  try {
    bitmap = await createImageBitmap(new Blob([jpeg as Uint8Array<ArrayBuffer>], { type: "image/jpeg" }));
    const { canvas, context } = drawInSteps(bitmap, width, height);
    if (grayscale) {
      // Takes the saturation of grey, which is none, and keeps how light each pixel is.
      context.globalCompositeOperation = "saturation";
      context.fillStyle = "gray";
      context.fillRect(0, 0, width, height);
    }
    const blob = await canvas.convertToBlob({ type: "image/jpeg", quality: quality / 100 });
    // Browsers may answer with a PNG instead of a type they can't write.
    return blob.type === "image/jpeg" ? new Uint8Array(await blob.arrayBuffer()) : null;
  } catch {
    // This image can't be read or is too large here. The original stays.
    return null;
  } finally {
    bitmap?.close();
  }
};

/** Browsers turn photos upright when they open them. */
export const redrawImage: Redraw = async ({ file, type, crop, width, height, format, quality }) => {
  let bitmap: ImageBitmap | undefined;
  try {
    bitmap = await createImageBitmap(new Blob([file as Uint8Array<ArrayBuffer>], { type }));
    if (crop) {
      const whole = bitmap;
      const left = Math.round(crop.left * whole.width);
      const top = Math.round(crop.top * whole.height);
      const keptWidth = Math.max(1, Math.round(crop.right * whole.width) - left);
      const keptHeight = Math.max(1, Math.round(crop.bottom * whole.height) - top);
      bitmap = await createImageBitmap(whole, left, top, keptWidth, keptHeight);
      whole.close();
    }
    const { canvas } = drawInSteps(bitmap, width, height);
    const blob = await canvas.convertToBlob({ type: `image/${format}`, quality: quality / 100 });
    return new Uint8Array(await blob.arrayBuffer());
  } catch {
    return null;
  } finally {
    bitmap?.close();
  }
};
