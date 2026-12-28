// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Stamps a picture on pages of a PDF. Pure TypeScript on top of pdf-lib, with no DOM or React
 * code, so it runs in a Web Worker in the browser and in Node for unit tests.
 *
 * Text watermarks arrive here as a picture too (lib/browser/watermark-image.ts), so any language
 * and font works. Like rotate, this edits the original document, so bookmarks and form fields
 * are kept.
 */
import {
  concatTransformationMatrix,
  drawObject,
  popGraphicsState,
  pushGraphicsState,
  setGraphicsState,
  type PDFImage,
  type PDFPage,
} from "pdf-lib";
import { loadSourcePdf, type LoadFailure } from "./load";
import { normaliseRotation } from "./rotation";
import {
  isOpacity,
  isPlacement,
  placeStamps,
  shownSize,
  stampMatrix,
  type Box,
  type WatermarkPlacement,
} from "./watermark-layout";

export type WatermarkFailure =
  /** Bad settings or pages. The page checks these first, so this is a bug guard. */
  | "range"
  /** The picture is not a PNG that can be read. */
  | "image"
  | LoadFailure;

export class WatermarkError extends Error {
  constructor(readonly reason: WatermarkFailure) {
    super(`Watermark failed: ${reason}`);
    this.name = "WatermarkError";
  }
}

export interface WatermarkSettings {
  placement: WatermarkPlacement;
  /** Above 0, at most 1. */
  opacity: number;
  /** 0-based pages to mark. */
  pages: readonly number[];
}

export interface WatermarkOptions {
  /** Called once the file is read and once more after saving: those are the slow steps. */
  onProgress?: (done: number, total: number) => void;
}

/** @param png The watermark as a PNG picture. */
export async function watermarkPdf(
  bytes: Uint8Array,
  png: Uint8Array,
  { placement, opacity, pages }: WatermarkSettings,
  { onProgress }: WatermarkOptions = {},
): Promise<{ bytes: Uint8Array; pageCount: number }> {
  if (!isPlacement(placement) || !isOpacity(opacity)) throw new WatermarkError("range");
  const loaded = await loadSourcePdf(bytes);
  if ("failure" in loaded) throw new WatermarkError(loaded.failure);
  const { doc, pageCount } = loaded;
  const chosen = new Set(pages);
  if (chosen.size === 0 || ![...chosen].every((i) => Number.isInteger(i) && i >= 0 && i < pageCount)) {
    throw new WatermarkError("range");
  }

  let image: PDFImage;
  try {
    image = await doc.embedPng(png);
  } catch (error) {
    if (error instanceof RangeError) throw error; // out of memory, reported by the worker
    throw new WatermarkError("image");
  }
  onProgress?.(1, 2);

  try {
    // One picture and one opacity setting, shared by every stamp, keep the file small.
    const look = doc.context.register(doc.context.obj({ Type: "ExtGState", ca: opacity, CA: opacity }));
    for (const [index, page] of doc.getPages().entries()) {
      if (!chosen.has(index)) continue;
      const box = visibleBox(page);
      const rotation = normaliseRotation(page.getRotation().angle);
      const stamps = placeStamps(shownSize(box, rotation), image.width / image.height, placement);
      const picture = page.node.newXObject("Watermark", image.ref);
      const state = page.node.newExtGState("WatermarkLook", look);
      page.pushOperators(pushGraphicsState(), setGraphicsState(state));
      for (const stamp of stamps) {
        page.pushOperators(
          pushGraphicsState(),
          concatTransformationMatrix(...stampMatrix(stamp, placement.angle, box, rotation)),
          drawObject(picture),
          popGraphicsState(),
        );
      }
      page.pushOperators(popGraphicsState());
    }
    const saved = await doc.save();
    onProgress?.(2, 2);
    return { bytes: saved, pageCount };
  } catch (error) {
    if (error instanceof RangeError) throw error;
    // Broken page tree that only fails once it is followed.
    throw new WatermarkError("invalid");
  }
}

/** US Letter: what pdf.js shows for a page without a usable size. */
const DEFAULT_BOX: Box = { x: 0, y: 0, width: 612, height: 792 };

/** The part of a page that viewers show: its crop box, cut to its media box. */
function visibleBox(page: PDFPage): Box {
  const media = readBox(() => page.getMediaBox()) ?? DEFAULT_BOX;
  const crop = readBox(() => page.getCropBox()) ?? media;
  const x = Math.max(media.x, crop.x);
  const y = Math.max(media.y, crop.y);
  const width = Math.min(media.x + media.width, crop.x + crop.width) - x;
  const height = Math.min(media.y + media.height, crop.y + crop.height) - y;
  return width > 0 && height > 0 ? { x, y, width, height } : media;
}

/** A box with its corners in the usual order, or null if it is missing, malformed or empty. */
function readBox(read: () => Box): Box | null {
  try {
    const { x, y, width, height } = read();
    if (width === 0 || height === 0) return null;
    return {
      x: Math.min(x, x + width),
      y: Math.min(y, y + height),
      width: Math.abs(width),
      height: Math.abs(height),
    };
  } catch {
    return null;
  }
}
