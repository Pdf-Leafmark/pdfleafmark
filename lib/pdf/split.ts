/**
 * Splits one PDF into several, each made of the given pages in the given order. Pure TypeScript
 * on top of pdf-lib: no DOM or React, so it runs in a Web Worker in the browser and in Node for
 * unit tests.
 *
 * Pages are copied as they are (content, size, rotation, annotations), without re-compressing
 * text or images. Document-level extras such as outlines (bookmarks) and form-field structure
 * are not carried over, as with merge.
 */
import { PDFDocument } from "pdf-lib";
import { loadSourcePdf, type LoadFailure } from "./load";

export type SplitFailure =
  /** No output was asked for, or an output has no pages. */
  | "empty"
  /** A page index is not in the document. The page checks ranges first, so this is a bug guard. */
  | "range"
  | LoadFailure;

export class SplitError extends Error {
  constructor(readonly reason: SplitFailure) {
    super(`Split failed: ${reason}`);
    this.name = "SplitError";
  }
}

export interface SplitOptions {
  /** Called after each output is written, so `total` is the number of outputs. */
  onProgress?: (done: number, total: number) => void;
}

export interface SplitResult {
  /** One PDF per group, in the same order. */
  parts: Uint8Array[];
  /** Page count of the source PDF. */
  sourcePageCount: number;
}

/**
 * @param groups 0-based page indices for each output file, e.g. [[0, 1, 2], [4]]. A page may
 *   appear in several groups, or more than once in one group.
 */
export async function splitPdf(
  bytes: Uint8Array,
  groups: readonly (readonly number[])[],
  { onProgress }: SplitOptions = {},
): Promise<SplitResult> {
  if (groups.length === 0 || groups.some((g) => g.length === 0)) throw new SplitError("empty");

  const loaded = await loadSourcePdf(bytes);
  if ("failure" in loaded) throw new SplitError(loaded.failure);
  const { doc: source, pageCount } = loaded;

  const inRange = (i: number) => Number.isInteger(i) && i >= 0 && i < pageCount;
  if (!groups.every((g) => g.every(inRange))) throw new SplitError("range");

  const parts: Uint8Array[] = [];
  for (const [index, group] of groups.entries()) {
    const out = await PDFDocument.create();
    let pages;
    try {
      pages = await out.copyPages(source, [...group]);
    } catch {
      // Broken page tree or objects that only fail once they are followed.
      throw new SplitError("invalid");
    }
    for (const page of pages) out.addPage(page);
    parts.push(await out.save());
    onProgress?.(index + 1, groups.length);
  }
  return { parts, sourcePageCount: pageCount };
}
