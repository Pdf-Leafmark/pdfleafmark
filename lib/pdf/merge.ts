/**
 * Merges PDFs into one, in the given order. Pure TypeScript on top of pdf-lib: no DOM or React,
 * so it runs in a Web Worker in the browser and in Node for unit tests.
 *
 * Pages are copied as they are (content, size, rotation, annotations), without re-compressing
 * text or images. Document-level extras such as outlines (bookmarks) and form-field
 * structure are not carried over.
 */
import { PDFDocument } from "pdf-lib";

export type MergeFailure =
  /** No input files. */
  | "empty"
  /** The file is encrypted (password or permission restrictions). pdf-lib cannot decrypt it. */
  | "encrypted"
  /** The file is damaged, is not a PDF, or has no pages. */
  | "invalid";

export class MergeError extends Error {
  constructor(
    readonly reason: MergeFailure,
    /** Position of the input file that caused the error, when one file is to blame. */
    readonly fileIndex?: number,
  ) {
    super(fileIndex === undefined ? `Merge failed: ${reason}` : `Merge failed: ${reason} (file ${fileIndex + 1})`);
    this.name = "MergeError";
  }
}

export interface MergeOptions {
  /**
   * Called after each step. There is one step per input file, plus a final one for writing
   * the output, so `total` is `inputs.length + 1`.
   */
  onProgress?: (done: number, total: number) => void;
}

export interface MergeResult {
  bytes: Uint8Array;
  pageCount: number;
}

export async function mergePdfs(inputs: readonly Uint8Array[], { onProgress }: MergeOptions = {}): Promise<MergeResult> {
  if (inputs.length === 0) throw new MergeError("empty");

  const total = inputs.length + 1;
  const merged = await PDFDocument.create();

  for (const [index, bytes] of inputs.entries()) {
    const source = await loadSource(bytes, index);
    let pages;
    try {
      pages = await merged.copyPages(source, source.getPageIndices());
    } catch {
      // Broken page tree or objects that only fail once they are followed.
      throw new MergeError("invalid", index);
    }
    for (const page of pages) merged.addPage(page);
    onProgress?.(index + 1, total);
  }

  const bytes = await merged.save();
  onProgress?.(total, total);
  return { bytes, pageCount: merged.getPageCount() };
}

async function loadSource(bytes: Uint8Array, index: number): Promise<PDFDocument> {
  let doc: PDFDocument;
  try {
    // ignoreEncryption lets us detect encryption with `isEncrypted` below: pdf-lib's own
    // EncryptedPDFError cannot be told apart with instanceof (its classes compile to ES5).
    // updateMetadata: false leaves the source untouched; it is only read from.
    doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
  } catch {
    throw new MergeError("invalid", index);
  }
  // Copying pages from an encrypted file would produce garbled pages, so refuse it.
  if (doc.isEncrypted) throw new MergeError("encrypted", index);
  let pageCount: number;
  try {
    pageCount = doc.getPageCount();
  } catch {
    throw new MergeError("invalid", index);
  }
  if (pageCount === 0) throw new MergeError("invalid", index);
  return doc;
}
