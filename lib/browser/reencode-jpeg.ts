// SPDX-License-Identifier: AGPL-3.0-only
/** Saves a JPEG again with the browser's own decoder and encoder. Runs in the compress Web Worker. */
import type { Reencode } from "@/lib/pdf/compress-images";

/** Safari can do this since version 16.4. */
export const canReencode = () => typeof OffscreenCanvas === "function" && "convertToBlob" in OffscreenCanvas.prototype;

function draw(source: CanvasImageSource, width: number, height: number) {
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) throw new Error("No canvas available");
  context.imageSmoothingQuality = "high";
  context.drawImage(source, 0, 0, width, height);
  return { canvas, context };
}

export const reencodeJpeg: Reencode = async ({ jpeg, width, height, quality, grayscale }) => {
  let bitmap: ImageBitmap | undefined;
  try {
    bitmap = await createImageBitmap(new Blob([jpeg as Uint8Array<ArrayBuffer>], { type: "image/jpeg" }));
    let source: ImageBitmap | OffscreenCanvas = bitmap;
    // In halves, because some browsers skip pixels when they shrink a lot at once.
    while (source.width > width * 2 && source.height > height * 2) {
      source = draw(source, Math.ceil(source.width / 2), Math.ceil(source.height / 2)).canvas;
    }
    const { canvas, context } = draw(source, width, height);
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
