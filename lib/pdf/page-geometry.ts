// SPDX-License-Identifier: AGPL-3.0-only
/**
 * The visible part of a PDF page, and how a point on the page as shown maps to the page's own
 * coordinates. Shared by the tools that add things to pages (watermark, annotate).
 *
 * "As shown" means after the page's own rotation, measured from the top-left corner with y down.
 */
import type { PDFPage } from "pdf-lib";
import type { Rotation } from "./rotation";

export interface Point {
  x: number;
  y: number;
}

export interface Size {
  width: number;
  height: number;
}

/** A rectangle in PDF coordinates: x and y are the bottom-left corner, y goes up. */
export interface Box extends Size {
  x: number;
  y: number;
}

/** US Letter: what pdf.js shows for a page without a usable size. */
const DEFAULT_BOX: Box = { x: 0, y: 0, width: 612, height: 792 };

/** The part of a page that viewers show: its crop box, cut to its media box. */
export function visibleBox(page: PDFPage): Box {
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

/** The size of a page as shown, after its own rotation. */
export const shownSize = ({ width, height }: Size, rotation: Rotation): Size =>
  rotation % 180 === 0 ? { width, height } : { width: height, height: width };

/** Turns a point on the page as shown into the page's own PDF coordinates. */
export function toPdfPoint({ x, y }: Point, box: Box, rotation: Rotation): [number, number] {
  switch (rotation) {
    case 0:
      return [box.x + x, box.y + box.height - y];
    case 90:
      return [box.x + y, box.y + x];
    case 180:
      return [box.x + box.width - x, box.y + y];
    case 270:
      return [box.x + box.width - y, box.y + box.height - x];
  }
}

/** The opposite of toPdfPoint. */
export function fromPdfPoint([x, y]: readonly [number, number], box: Box, rotation: Rotation): Point {
  const [left, bottom] = [x - box.x, y - box.y];
  switch (rotation) {
    case 0:
      return { x: left, y: box.height - bottom };
    case 90:
      return { x: bottom, y: left };
    case 180:
      return { x: box.width - left, y: bottom };
    case 270:
      return { x: box.height - bottom, y: box.width - left };
  }
}
