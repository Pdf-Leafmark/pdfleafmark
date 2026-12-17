// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Builds a new PDF from one source PDF's pages: reordered, repeated, left out, rotated, with
 * blank pages added. Pure TypeScript on top of pdf-lib, with no DOM or React code, so it runs in
 * a Web Worker in the browser and in Node for unit tests.
 *
 * Pages are copied as they are (content, size, annotations), without re-compressing text or
 * images. Rotation is added to each page's own /Rotate. As with split, document-level extras such
 * as outlines (bookmarks) and form-field structure are not carried over.
 */
import { PDFDocument, degrees } from "pdf-lib";
import { loadSourcePdf, type LoadFailure } from "./load";

export type Rotation = 0 | 90 | 180 | 270;

export const ROTATIONS: readonly Rotation[] = [0, 90, 180, 270];

/** One page of the output, in order. */
export type OrganizePage =
  /** A copy of source page `source` (0-based), turned clockwise by `rotate`. */
  | { kind: "page"; source: number; rotate: Rotation }
  /** An empty page the size of source page `sizeOf` (0-based), turned clockwise by `rotate`. */
  | { kind: "blank"; sizeOf: number; rotate: Rotation };

export type OrganizeFailure =
  /** The output would have no pages. */
  | "empty"
  /** A page index or rotation is not valid. The page checks them first, so this is a bug guard. */
  | "range"
  | LoadFailure;

export class OrganizeError extends Error {
  constructor(readonly reason: OrganizeFailure) {
    super(`Organize failed: ${reason}`);
    this.name = "OrganizeError";
  }
}

export interface OrganizeOptions {
  /** Called as pages are added, then once more after saving, so `total` is page count + 1. */
  onProgress?: (done: number, total: number) => void;
}

export interface OrganizeResult {
  bytes: Uint8Array;
  pageCount: number;
  sourcePageCount: number;
}

/** Report progress about every this many pages, so huge documents do not flood the page with messages. */
const PROGRESS_STEP = 10;

const normalise = (angle: number): Rotation => ((((Math.round(angle / 90) * 90) % 360) + 360) % 360) as Rotation;

export async function organizePdf(
  bytes: Uint8Array,
  pages: readonly OrganizePage[],
  { onProgress }: OrganizeOptions = {},
): Promise<OrganizeResult> {
  if (pages.length === 0) throw new OrganizeError("empty");

  const loaded = await loadSourcePdf(bytes);
  if ("failure" in loaded) throw new OrganizeError(loaded.failure);
  const { doc: source, pageCount } = loaded;

  const inRange = (i: number) => Number.isInteger(i) && i >= 0 && i < pageCount;
  const valid = pages.every(
    (p) => ROTATIONS.includes(p.rotate) && inRange(p.kind === "page" ? p.source : p.sizeOf),
  );
  if (!valid) throw new OrganizeError("range");

  const out = await PDFDocument.create();
  const total = pages.length + 1;
  try {
    // One copyPages call for all pages shares the copied resources (fonts, images) between them.
    const copied = await out.copyPages(
      source,
      pages.flatMap((p) => (p.kind === "page" ? [p.source] : [])),
    );
    let next = 0;
    for (const [index, spec] of pages.entries()) {
      if (spec.kind === "page") {
        const page = out.addPage(copied[next++]);
        page.setRotation(degrees(normalise(page.getRotation().angle + spec.rotate)));
      } else {
        const model = source.getPage(spec.sizeOf);
        const { width, height } = model.getSize();
        const page = out.addPage([width, height]);
        // Same own rotation as the model page, so the blank page looks the same way round.
        page.setRotation(degrees(normalise(model.getRotation().angle + spec.rotate)));
      }
      if ((index + 1) % PROGRESS_STEP === 0) onProgress?.(index + 1, total);
    }
  } catch {
    // Broken page tree or objects that only fail once they are followed.
    throw new OrganizeError("invalid");
  }

  const result = await out.save();
  onProgress?.(total, total);
  return { bytes: result, pageCount: pages.length, sourcePageCount: pageCount };
}
