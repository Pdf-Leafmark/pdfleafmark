// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Adds the text that OCR found to a PDF as an invisible layer, so that the pages look the same but
 * can be searched and copied. Pure TypeScript on top of pdf-lib: it runs in a Web Worker in the
 * browser and in Node for unit tests.
 *
 * Tesseract can write such a layer itself, but in its version some readers copy Arabic and Urdu
 * words backwards, and Chinese and Japanese get spaces inside words, so searching fails.
 */
import {
  PDFHexString,
  PDFName,
  TextRenderingMode,
  beginText,
  endText,
  popGraphicsState,
  pushGraphicsState,
  setCharacterSqueeze,
  setFontAndSize,
  setTextMatrix,
  setTextRenderingMode,
  showText,
  type PDFDocument,
  type PDFOperator,
  type PDFPage,
  type PDFRef,
} from "pdf-lib";
import { hasSpaceBetween, type OcrLine, type OcrPage, type OcrWord } from "@/lib/ocr/page-words";
import { RTL_LETTER } from "./extract-text";
import { loadSourcePdf, type LoadFailure } from "./load";
import { shownSize, toPdfPoint, visibleBox, type Point } from "./page-geometry";
import { normaliseRotation } from "./rotation";

export type OcrLayerFailure =
  /** A page that is not in the PDF. The page checks this first, so this is a bug guard. */
  "range" | LoadFailure;

export class OcrLayerError extends Error {
  constructor(readonly reason: OcrLayerFailure) {
    super(`Adding text failed: ${reason}`);
    this.name = "OcrLayerError";
  }
}

export interface OcrLayerOptions {
  onProgress?: (done: number, total: number) => void;
}

export async function addOcrLayer(
  bytes: Uint8Array,
  pages: readonly OcrPage[],
  { onProgress }: OcrLayerOptions = {},
): Promise<{ bytes: Uint8Array; pageCount: number }> {
  const loaded = await loadSourcePdf(bytes);
  if ("failure" in loaded) throw new OcrLayerError(loaded.failure);
  const { doc, pageCount } = loaded;
  if (pages.some(({ index }) => index >= pageCount)) throw new OcrLayerError("range");
  onProgress?.(1, 2);

  try {
    const font = addInvisibleFont(doc);
    for (const page of pages) if (page.lines.length > 0) addPageText(doc.getPage(page.index), page, font);
  } catch {
    // Broken page tree or page content that only fails once it is followed.
    throw new OcrLayerError("invalid");
  }

  // Form fields are not touched, so their appearance must not be redrawn.
  const result = await doc.save({ updateFieldAppearances: false });
  onProgress?.(2, 2);
  return { bytes: result, pageCount };
}

/** Letters of right-to-left words as they appear on the page. Numbers in them still run left to right. */
const asPrinted = (text: string) =>
  RTL_LETTER.test(text)
    ? [...text].reverse().join("").replace(/\p{Nd}+(?:[.,:/]\p{Nd}+)*/gu, (number) => [...number].reverse().join(""))
    : text;

/**
 * The words of a line from left to right, as they appear on the page, with spaces filling the gaps
 * between them. That is how PDFs store right-to-left text too: readers put it in reading order
 * themselves when copying or searching.
 */
export function linePieces({ words }: Pick<OcrLine, "words">): OcrWord[] {
  const printed = [...words].sort((a, b) => a.left - b.left);
  return printed.flatMap((word, i): OcrWord[] => {
    const text = asPrinted(word.text);
    const next = printed[i + 1];
    if (!next) return [{ ...word, text }];
    if (!hasSpaceBetween(word.text, next.text)) return [{ ...word, text, right: next.left }];
    // Never into the next word, because some readers mix up the letters of words that overlap.
    const right = Math.min(word.right, next.left);
    return [{ ...word, text, right }, { ...word, text: " ", left: right, right: next.left }];
  });
}

/** Every character of the invisible font is half as wide as it is tall. */
const CHARACTER_WIDTH = 0.5;

function addPageText(page: PDFPage, { width, height, angle, lines }: OcrPage, font: PDFRef) {
  const box = visibleBox(page);
  const rotation = normaliseRotation(page.getRotation().angle);
  const shown = shownSize(box, rotation);
  const [cos, sin] = [Math.cos(-angle), Math.sin(-angle)];
  /** From a pixel of the straightened picture to the page's own coordinates. */
  const place = ({ x, y }: Point) => {
    const [fromX, fromY] = [x - width / 2, y - height / 2];
    return toPdfPoint(
      {
        x: ((width / 2 + fromX * cos - fromY * sin) * shown.width) / width,
        y: ((height / 2 + fromX * sin + fromY * cos) * shown.height) / height,
      },
      box,
      rotation,
    );
  };

  // Words stay level and only their positions follow a crooked line: some readers, pdf.js among them,
  // split lines apart when their text is both sloped and stretched.
  const [origin, along] = [toPdfPoint({ x: 0, y: 0 }, box, rotation), toPdfPoint({ x: 1, y: 0 }, box, rotation)];
  const [a, b] = [along[0] - origin[0], along[1] - origin[1]];

  const name = page.node.newFontDictionary("OcrText", font);
  const operators: PDFOperator[] = [
    pushGraphicsState(),
    beginText(),
    setTextRenderingMode(TextRenderingMode.Invisible),
  ];
  for (const line of lines) {
    const size = (Math.max(1, line.height) * shown.height) / height;
    operators.push(setFontAndSize(name, size));
    for (const { text, left, right, bottom } of linePieces(line)) {
      const middle = place({ x: (left + right) / 2, y: bottom });
      const length = (Math.max(1, right - left) * shown.width) / width;
      operators.push(
        setTextMatrix(a, b, -b, a, middle[0] - (a * length) / 2, middle[1] - (b * length) / 2),
        // Stretched so that a selection covers exactly the printed word.
        setCharacterSqueeze((100 * length) / (text.length * CHARACTER_WIDTH * size)),
        showText(utf16Hex(text)),
      );
    }
  }
  operators.push(endText(), popGraphicsState());
  page.pushOperators(...operators);
}

/** The font's character codes are the text's UTF-16 codes. */
const utf16Hex = (text: string): PDFHexString =>
  PDFHexString.of(Array.from({ length: text.length }, (_, i) => text.charCodeAt(i).toString(16).padStart(4, "0")).join(""));

/**
 * pdf.ttf from Tesseract (https://github.com/tesseract-ocr/tesseract, Apache-2.0), the font it uses
 * for the same purpose: 572 bytes, with one empty character that stands for every letter of every script.
 */
const GLYPHLESS_FONT =
  "AAEAAAAKAIAAAwAgT1MvMlbeyJQAAAEoAAAAYGNtYXAACgA0AAABkAAAAB5nbHlmFSJBJAAAAbgAAAAYaGVhZAt48WUAAACsAAAANmhoZWEMAgQCAAAA5AAAACRobXR4BAAAAAAAAYgAAAAIbG9jYQAMAAAAAAGwAAAABm1heHAABAAFAAABCAAAACBuYW1l8usW2gAAAdAAAABLcG9zdAABAAEAAAIcAAAAIAABAAAAAQAAsJRxEF8PPPUEBwgAAAAAAM+a/G4AAAAA1MOn8gAAAAAEAAgAAAAAEAACAAAAAAAAAAEAAAgA//8AAAQAAAAAAAQAAAEAAAAAAAAAAAAAAAAAAAACAAEAAAACAAQAAQAAAAAAAQAAAAAAAAAAAAAAAAAAAAAAAwAAAZAABQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAUAAQABAAAAAAAAAAAAAAAAAAAAAAAAAAAAR09PRwBAAAAAAAAB//8AAAABAAGAAAAAAAAAAAAAAAAAAAABAAAAAAAABAAAAAAAAAIAAQAAAAAAFAADAAAAAAAUAAYACgAAAAAAAAAAAAAAAAAMAAAAAQAAAAAEAAgAAAMAADEhESEEAPwACAAAAAADACoAAAADAAAABQAWAAAAAQAAAAAABQALABYAAwABBAkABQAWAAAAVgBlAHIAcwBpAG8AbgAgADEALgAwVmVyc2lvbiAxLjAAAAEAAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAA=";

/** Tells readers which letter each character code stands for: itself. */
const TO_UNICODE = `/CIDInit /ProcSet findresource begin
12 dict begin
begincmap
/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def
/CMapName /Adobe-Identity-UCS def
/CMapType 2 def
1 begincodespacerange
<0000> <FFFF>
endcodespacerange
1 beginbfrange
<0000> <FFFF> <0000>
endbfrange
endcmap
CMapName currentdict /CMap defineresource pop
end
end`;

function addInvisibleFont({ context }: PDFDocument): PDFRef {
  const program = Uint8Array.from(atob(GLYPHLESS_FONT), (c) => c.charCodeAt(0));
  // Two bytes for each character code: all show character 1, the empty one.
  const glyphs = new Uint8Array(2 * 0x10000).map((_, i) => i % 2);
  const baseFont = "GlyphLessFont";
  const descriptor = context.register(
    context.obj({
      Type: "FontDescriptor",
      FontName: baseFont,
      Flags: 5,
      FontBBox: [0, 0, 500, 1000],
      ItalicAngle: 0,
      Ascent: 1000,
      Descent: -1,
      CapHeight: 1000,
      StemV: 80,
      FontFile2: context.register(context.flateStream(program, { Length1: program.length })),
    }),
  );
  const descendant = context.obj({
    Type: "Font",
    Subtype: "CIDFontType2",
    BaseFont: baseFont,
    FontDescriptor: descriptor,
    DW: 1000 * CHARACTER_WIDTH,
    CIDToGIDMap: context.register(context.flateStream(glyphs)),
  });
  descendant.set(
    PDFName.of("CIDSystemInfo"),
    context.obj({ Registry: PDFHexString.of("41646f6265"), Ordering: PDFHexString.of("4964656e74697479"), Supplement: 0 }),
  );
  return context.register(
    context.obj({
      Type: "Font",
      Subtype: "Type0",
      BaseFont: baseFont,
      Encoding: "Identity-H",
      DescendantFonts: [context.register(descendant)],
      ToUnicode: context.register(context.flateStream(TO_UNICODE)),
    }),
  );
}
