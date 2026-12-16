import type { Page } from "@playwright/test";
import { PDFDocument, type PDFRawStream } from "pdf-lib";

/** Logs CSP violations as console errors, and collects console errors. */
export async function watchConsole(page: Page) {
  const errors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (e) => {
      console.error(`CSP violation: ${e.violatedDirective} ${e.blockedURI}`);
    });
  });
  return errors;
}

/** The label drawn on each page by the fixture (e.g. "A p1"), read from the page's content stream. */
export async function pageLabels(bytes: Uint8Array): Promise<string[]> {
  const doc = await PDFDocument.load(bytes);
  return doc.getPages().map((page) => {
    // The fixtures' content streams are uncompressed, and merging or splitting copies them unchanged.
    const stream = page.node.Contents() as PDFRawStream;
    const text = Buffer.from(stream.getContents()).toString("latin1");
    return /\((.*?)\) Tj/.exec(text)?.[1] ?? "?";
  });
}

/**
 * Tiny, valid PDFs generated in code (AGENTS.md > Testing: no large binary fixtures).
 * Each page shows a big label on a coloured band, so thumbnails are visibly different.
 * Uses the non-embedded Helvetica font, which makes pdf.js load our self-hosted standard fonts.
 */
export function makePdf(label: string, pages = 1, rgb: [number, number, number] = [0.1, 0.5, 0.3]): Buffer {
  const objects: string[] = [];
  const pageIds = Array.from({ length: pages }, (_, i) => 4 + i * 2);
  objects[1] = "<< /Type /Catalog /Pages 2 0 R >>";
  objects[2] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pages} >>`;
  objects[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>";
  pageIds.forEach((id, i) => {
    const text = pages > 1 ? `${label} p${i + 1}` : label;
    const stream = `${rgb.join(" ")} rg 0 600 595 242 re f BT /F1 96 Tf 1 1 1 rg 40 680 Td (${text}) Tj ET`;
    objects[id] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${id + 1} 0 R >>`;
    objects[id + 1] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
  });

  let out = "%PDF-1.7\n";
  const offsets: number[] = [];
  for (let id = 1; id < objects.length; id++) {
    offsets[id] = out.length;
    out += `${id} 0 obj\n${objects[id]}\nendobj\n`;
  }
  const xref = out.length;
  out += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  for (let id = 1; id < objects.length; id++) out += `${String(offsets[id]).padStart(10, "0")} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}

export const pdfFile = (name: string, pages = 1, rgb?: [number, number, number]) => ({
  name,
  mimeType: "application/pdf",
  buffer: makePdf(name.replace(/\.pdf$/i, "").toUpperCase(), pages, rgb),
});

/** Has a PDF header but nothing a parser can use. */
export const corruptPdfFile = (name: string) => ({
  name,
  mimeType: "application/pdf",
  buffer: Buffer.from("%PDF-1.7\nthis is not really a pdf\n%%EOF\n"),
});
