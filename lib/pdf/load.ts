/**
 * Loads a source PDF for reading, shared by the merge and split tools. Pure TypeScript on top
 * of pdf-lib: no DOM or React.
 */
import { PDFDocument } from "pdf-lib";

export type LoadFailure =
  /** The file is encrypted (password or permission restrictions). pdf-lib cannot decrypt it. */
  | "encrypted"
  /** The file is damaged, is not a PDF, or has no pages. */
  | "invalid";

export interface LoadedPdf {
  doc: PDFDocument;
  pageCount: number;
}

/** Loads `bytes`, or returns why it cannot be used. Never throws. */
export async function loadSourcePdf(bytes: Uint8Array): Promise<LoadedPdf | { failure: LoadFailure }> {
  let doc: PDFDocument;
  try {
    // ignoreEncryption lets us detect encryption with `isEncrypted` below: pdf-lib's own
    // EncryptedPDFError cannot be told apart with instanceof (its classes compile to ES5).
    // updateMetadata: false leaves the source untouched; it is only read from.
    doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
  } catch {
    return { failure: "invalid" };
  }
  // Copying pages from an encrypted file would produce garbled pages, so refuse it.
  if (doc.isEncrypted) return { failure: "encrypted" };
  let pageCount: number;
  try {
    pageCount = doc.getPageCount();
  } catch {
    return { failure: "invalid" };
  }
  if (pageCount === 0) return { failure: "invalid" };
  return { doc, pageCount };
}
