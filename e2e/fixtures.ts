import { createHash } from "node:crypto";
import { expect, type Locator, type Page } from "@playwright/test";
import { PDFDocument, decodePDFRawStream, type PDFRawStream } from "pdf-lib";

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

/** Replaces the clipboard, which needs different permissions in each browser. Returns what was copied last. */
export async function stubClipboard(page: Page, { refuse = false } = {}) {
  await page.addInitScript((refuses) => {
    const w = window as unknown as { __copied: string | null };
    w.__copied = null;
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async (text: string) => {
          if (refuses) throw new DOMException("refused", "NotAllowedError");
          w.__copied = text;
        },
      },
    });
  }, refuse);
  return () => page.evaluate(() => (window as unknown as { __copied: string | null }).__copied);
}

/** The label drawn on each page by the fixture (e.g. "A p1"), read from the page's content stream. */
export async function pageLabels(bytes: Uint8Array): Promise<string[]> {
  const doc = await PDFDocument.load(bytes);
  return doc.getPages().map((page) => {
    // Uncompressed in the fixtures, but qpdf compresses them when it removes a password.
    const stream = page.node.Contents() as PDFRawStream;
    const text = Buffer.from(decodePDFRawStream(stream).decode()).toString("latin1");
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

  return assemblePdf(objects);
}

/** Joins numbered objects (1-based) into a PDF with a valid cross-reference table. */
function assemblePdf(objects: readonly string[], trailer = ""): Buffer {
  let out = "%PDF-1.7\n";
  const offsets: number[] = [];
  for (let id = 1; id < objects.length; id++) {
    offsets[id] = out.length;
    out += `${id} 0 obj\n${objects[id]}\nendobj\n`;
  }
  const xref = out.length;
  out += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  for (let id = 1; id < objects.length; id++) out += `${String(offsets[id]).padStart(10, "0")} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length} /Root 1 0 R ${trailer} >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}

export const pdfFile = (name: string, pages = 1, rgb?: [number, number, number]) => ({
  name,
  mimeType: "application/pdf",
  buffer: makePdf(name.replace(/\.pdf$/i, "").toUpperCase(), pages, rgb),
});

/**
 * A PDF with the given lines of text on each page. "" leaves a line's height empty, and a page
 * with no lines has only a drawing, like a scan. With `forbidCopy` the file is encrypted so that
 * it opens without a password but its permissions do not allow copying text.
 */
export function makeTextPdf(pages: readonly (readonly string[])[], { forbidCopy = false } = {}): Buffer {
  const security = forbidCopy ? noCopySecurity() : null;
  const objects: string[] = [];
  objects[1] = "<< /Type /Catalog /Pages 2 0 R >>";
  objects[2] = `<< /Type /Pages /Kids [${pages.map((_, i) => `${4 + i * 2} 0 R`).join(" ")}] /Count ${pages.length} >>`;
  objects[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>";
  pages.forEach((lines, i) => {
    const id = 4 + i * 2;
    const text = lines
      .map((line, n) => (line ? `BT /F1 14 Tf 60 ${760 - n * 18} Td (${line}) Tj ET` : ""))
      .join("\n");
    const plain = `0.8 g 60 100 200 80 re f 0 g\n${text}`;
    const stream = security ? security.encrypt(id + 1, plain) : plain;
    objects[id] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${id + 1} 0 R >>`;
    objects[id + 1] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
  });
  return assemblePdf(objects, security?.trailer);
}

/** Standard PDF security (revision 2, 40-bit) with an empty user password and copying switched off. Test data only. */
function noCopySecurity() {
  const pad = Buffer.from("28bf4e5e4e758a4164004e56fffa01082e2e00b6d0683e802f0ca9fe6453697a", "hex");
  const id = Buffer.alloc(16, 7);
  const permissions = -20; // every permission except bit 5 (copy)
  const p = Buffer.alloc(4);
  p.writeInt32LE(permissions);
  const md5 = (...parts: Buffer[]) => createHash("md5").update(Buffer.concat(parts)).digest();
  const owner = rc4(md5(pad).subarray(0, 5), pad);
  const key = md5(pad, owner, p, id).subarray(0, 5);
  const user = rc4(key, pad);
  return {
    trailer:
      `/ID [<${id.toString("hex")}> <${id.toString("hex")}>] /Encrypt << /Filter /Standard /V 1 /R 2 /Length 40 ` +
      `/P ${permissions} /O <${owner.toString("hex")}> /U <${user.toString("hex")}> >>`,
    encrypt: (objectId: number, text: string) => {
      const suffix = Buffer.from([objectId & 255, (objectId >> 8) & 255, (objectId >> 16) & 255, 0, 0]);
      return rc4(md5(key, suffix).subarray(0, 10), Buffer.from(text, "latin1")).toString("latin1");
    },
  };
}

/** RC4, which old PDF encryption needs and current OpenSSL no longer offers. */
function rc4(key: Buffer, data: Buffer): Buffer {
  const s = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 0, j = 0; i < 256; i++) {
    j = (j + s[i] + key[i % key.length]) & 255;
    [s[i], s[j]] = [s[j], s[i]];
  }
  let i = 0;
  let j = 0;
  return Buffer.from(
    data.map((byte) => {
      i = (i + 1) & 255;
      j = (j + s[i]) & 255;
      [s[i], s[j]] = [s[j], s[i]];
      return byte ^ s[(s[i] + s[j]) & 255];
    }),
  );
}

export const textPdfFile = (
  name: string,
  pages: readonly (readonly string[])[],
  options?: { forbidCopy?: boolean },
) => ({ name, mimeType: "application/pdf", buffer: makeTextPdf(pages, options) });

/**
 * A scan: each page is only a picture of the given lines of text, drawn by the test's browser.
 * `lean` turns the lines by that many radians, like a page that was not straight on the scanner.
 */
export async function scanFile(page: Page, name: string, pages: readonly (readonly string[])[], { lean = 0 } = {}) {
  const pictures = await page.evaluate(
    ([sheets, angle]) =>
      sheets.map((lines) => {
        const canvas = document.createElement("canvas");
        canvas.width = 1240;
        canvas.height = 1754;
        const context = canvas.getContext("2d")!;
        context.fillStyle = "#fff";
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.translate(620, 877);
        context.rotate(angle);
        context.translate(-620, -877);
        context.fillStyle = "#111";
        context.font = "44px Arial, Helvetica, sans-serif";
        lines.forEach((line, i) => context.fillText(line, 130, 200 + i * 80));
        return canvas.toDataURL("image/png");
      }),
    [pages, lean] as const,
  );
  const doc = await PDFDocument.create();
  for (const picture of pictures) {
    doc.addPage([595, 842]).drawImage(await doc.embedPng(picture), { x: 0, y: 0, width: 595, height: 842 });
  }
  return { name, mimeType: "application/pdf", buffer: Buffer.from(await doc.save()) };
}

/** Joins the pages of several PDF files into one. */
export async function joinFiles(name: string, files: readonly { buffer: Buffer }[]) {
  const doc = await PDFDocument.create();
  for (const { buffer } of files) {
    const source = await PDFDocument.load(buffer);
    for (const page of await doc.copyPages(source, source.getPageIndices())) doc.addPage(page);
  }
  return { name, mimeType: "application/pdf", buffer: Buffer.from(await doc.save()) };
}

/** Has a PDF header but nothing a parser can use. */
export const corruptPdfFile = (name: string) => ({
  name,
  mimeType: "application/pdf",
  buffer: Buffer.from("%PDF-1.7\nthis is not really a pdf\n%%EOF\n"),
});

/** Holds back page previews until the returned function is called. Call it before page.goto(). */
export async function holdPreviews(page: Page) {
  await page.addInitScript(() => {
    const toBlob = HTMLCanvasElement.prototype.toBlob;
    const released = new Promise<void>((resolve) => {
      window.addEventListener("test:release-previews", () => resolve(), { once: true });
    });
    HTMLCanvasElement.prototype.toBlob = function (...args) {
      void released.then(() => toBlob.apply(this, args));
    };
  });
  return () => page.evaluate(() => void window.dispatchEvent(new Event("test:release-previews")));
}

/** Picks up a sortable item with the keyboard, and waits until the arrow keys can move it. */
export async function pickUpWithKeyboard(handle: Locator) {
  await handle.focus();
  await handle.press("Space");
  await expect(handle).toHaveAttribute("aria-pressed", "true");
  await expect(handle.page().locator('[id^="DndLiveRegion"]')).toContainText("is over position");
  // dnd-kit starts to listen for arrow keys in a timer, and loses keys pressed before that. This timer runs after it.
  await handle.evaluate(() => new Promise((resolve) => setTimeout(resolve)));
}
