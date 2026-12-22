// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Turns pages of a PDF. Pure TypeScript on top of pdf-lib, with no DOM or React code, so it runs
 * in a Web Worker in the browser and in Node for unit tests.
 *
 * Unlike organize, which copies pages into a new PDF, this changes each page's /Rotate in the
 * original document, so bookmarks, form fields and other document-level extras are kept.
 */
import { degrees } from "pdf-lib";
import { loadSourcePdf, type LoadFailure } from "./load";
import { isRotation, normaliseRotation, type Rotation } from "./rotation";

export type RotateFailure =
  /** Not exactly one valid rotation per page. The page checks this first, so this is a bug guard. */
  "range" | LoadFailure;

export class RotateError extends Error {
  constructor(readonly reason: RotateFailure) {
    super(`Rotate failed: ${reason}`);
    this.name = "RotateError";
  }
}

export interface RotateOptions {
  /** Called once the file is read and once more after saving: those are the slow steps. */
  onProgress?: (done: number, total: number) => void;
}

/** @param rotations Extra clockwise rotation for each page, in page order; 0 leaves a page as it is. */
export async function rotatePdf(
  bytes: Uint8Array,
  rotations: readonly Rotation[],
  { onProgress }: RotateOptions = {},
): Promise<{ bytes: Uint8Array; pageCount: number }> {
  const loaded = await loadSourcePdf(bytes);
  if ("failure" in loaded) throw new RotateError(loaded.failure);
  const { doc, pageCount } = loaded;
  if (rotations.length !== pageCount || !rotations.every(isRotation)) throw new RotateError("range");
  onProgress?.(1, 2);

  try {
    for (const [index, page] of doc.getPages().entries()) {
      if (rotations[index] === 0) continue;
      // getRotation includes a rotation inherited from the page tree.
      page.setRotation(degrees(normaliseRotation(page.getRotation().angle + rotations[index])));
    }
  } catch {
    // Broken page tree that only fails once it is followed.
    throw new RotateError("invalid");
  }

  // Form fields are not touched, so their appearance must not be redrawn.
  const result = await doc.save({ updateFieldAppearances: false });
  onProgress?.(2, 2);
  return { bytes: result, pageCount };
}
