/**
 * PDF fixtures generated in code for unit tests (AGENTS.md > Testing: no large binary fixtures).
 * Test-only: never import this from app code.
 */
import { PDFDocument, PDFName, StandardFonts, degrees } from "pdf-lib";

export interface FixturePage {
  width: number;
  height?: number;
  rotate?: 0 | 90 | 180 | 270;
}

/** A PDF whose pages have the given sizes. Unique widths make page order easy to check. */
export async function makePdf(pages: readonly FixturePage[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const { width, height = 400, rotate = 0 } of pages) {
    const page = doc.addPage([width, height]);
    page.drawText(`w${width}`, { x: 10, y: 10, size: 12, font });
    if (rotate) page.setRotation(degrees(rotate));
  }
  return doc.save();
}

/** `count` pages with widths start, start+1, ... */
export function makeNumberedPdf(start: number, count: number): Promise<Uint8Array> {
  return makePdf(Array.from({ length: count }, (_, i) => ({ width: start + i })));
}

/** A PDF whose trailer declares encryption, which is all pdf-lib checks before refusing it. */
export async function makeEncryptedPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.addPage([300, 300]);
  doc.context.trailerInfo.Encrypt = doc.context.register(
    doc.context.obj({ Filter: PDFName.of("Standard"), V: 1, R: 2, P: -4 }),
  );
  return doc.save({ useObjectStreams: false });
}

export const corruptPdf = (): Uint8Array => new TextEncoder().encode("%PDF-1.7\nthis is not really a pdf\n%%EOF\n");

export const notAPdf = (): Uint8Array => new TextEncoder().encode("Hello, I am a text file.");

/** Page widths of a PDF, in order, for asserting page order. */
export async function pageWidths(bytes: Uint8Array): Promise<number[]> {
  const doc = await PDFDocument.load(bytes);
  return doc.getPages().map((p) => Math.round(p.getWidth()));
}
