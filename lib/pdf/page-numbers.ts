// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Writes page numbers on a PDF. Pure TypeScript on top of pdf-lib, with no DOM or React code, so
 * it runs in a Web Worker in the browser and in Node for unit tests.
 *
 * The numbers are real text in fonts that every PDF app has built in, so they are sharp, can be
 * searched and add almost nothing to the file. Like watermark, this edits the original document,
 * so bookmarks and form fields are kept.
 */
import {
  PDFName,
  PDFNumber,
  StandardFonts,
  beginMarkedContent,
  beginText,
  concatTransformationMatrix,
  endMarkedContent,
  endText,
  fill,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
  setFillingRgbColor,
  setFontAndSize,
  showText,
  type PDFDocument,
  type PDFFont,
  type PDFPage,
} from "pdf-lib";
import { loadSourcePdf, type LoadFailure } from "./load";
import { shownSize, toPdfPoint, visibleBox } from "./page-geometry";
import {
  areLabelGroups,
  isNumberPlacement,
  layoutLabel,
  type LabelGroup,
  type NumberFont,
  type NumberPlacement,
} from "./page-number-plan";
import { normaliseRotation } from "./rotation";

export type PageNumbersFailure =
  /** Bad settings or pages. The page checks these first, so this is a bug guard. */
  "range" | LoadFailure;

export class PageNumbersError extends Error {
  constructor(readonly reason: PageNumbersFailure) {
    super(`Adding page numbers failed: ${reason}`);
    this.name = "PageNumbersError";
  }
}

export interface PageNumbersSettings {
  placement: NumberPlacement;
  groups: readonly LabelGroup[];
}

export interface PageNumbersOptions {
  /** Called once the file is read and once more after saving: those are the slow steps. */
  onProgress?: (done: number, total: number) => void;
}

const FONTS: Record<NumberFont, StandardFonts> = {
  Helvetica: StandardFonts.Helvetica,
  Times: StandardFonts.TimesRoman,
  Courier: StandardFonts.Courier,
};

export async function addPageNumbers(
  bytes: Uint8Array,
  { placement, groups }: PageNumbersSettings,
  { onProgress }: PageNumbersOptions = {},
): Promise<{ bytes: Uint8Array; pageCount: number }> {
  if (!isNumberPlacement(placement) || !areLabelGroups(groups)) throw new PageNumbersError("range");
  const loaded = await loadSourcePdf(bytes);
  if ("failure" in loaded) throw new PageNumbersError(loaded.failure);
  const { doc, pageCount } = loaded;
  const numbered = groups.flatMap(({ labels }) => labels.map(({ page }) => page));
  const inRange = numbered.length > 0 && numbered.every((page) => page < pageCount);
  if (!inRange || new Set(numbered).size !== numbered.length) throw new PageNumbersError("range");
  onProgress?.(1, 2);

  try {
    const sheets = doc.getPages();
    const fonts = await embedFonts(doc, groups);
    for (const group of groups) {
      const font = fonts.get(group.font)!;
      for (const { page, text } of group.labels) writeLabel(sheets[page], page, text, font, group, placement);
    }
    const saved = await doc.save();
    onProgress?.(2, 2);
    return { bytes: saved, pageCount };
  } catch (error) {
    if (error instanceof RangeError) throw error; // out of memory, reported by the worker
    // Broken page tree that only fails once it is followed.
    throw new PageNumbersError("invalid");
  }
}

async function embedFonts(doc: PDFDocument, groups: readonly LabelGroup[]): Promise<Map<NumberFont, PDFFont>> {
  const fonts = new Map<NumberFont, PDFFont>();
  for (const { font } of groups) if (!fonts.has(font)) fonts.set(font, await doc.embedFont(FONTS[font]));
  return fonts;
}

/** Letter by letter, because pdf-lib's width of a whole text includes kerning, which is not drawn. */
const unitWidth = (font: PDFFont, text: string): number =>
  [...text].reduce((sum, letter) => sum + font.widthOfTextAtSize(letter, 1), 0);

/** How many points one unit of the page is. Almost always 1; very large drawings use more. */
function pageUnit(page: PDFPage): number {
  const unit = page.node.lookup(PDFName.of("UserUnit"));
  return unit instanceof PDFNumber && unit.asNumber() > 0 ? unit.asNumber() : 1;
}

const rgb = (hex: string): [number, number, number] =>
  [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];

function writeLabel(
  page: PDFPage,
  index: number,
  text: string,
  font: PDFFont,
  { color, background }: LabelGroup,
  placement: NumberPlacement,
) {
  const visible = visibleBox(page);
  const rotation = normaliseRotation(page.getRotation().angle);
  const unit = pageUnit(page);
  const { width, height } = shownSize(visible, rotation);
  const { size, x, y, box } = layoutLabel(
    { width: width * unit, height: height * unit },
    index,
    unitWidth(font, text),
    placement,
  );
  const [left, bottom] = toPdfPoint({ x: x / unit, y: y / unit }, visible, rotation);
  // The page is turned clockwise when shown, so the text is turned back by the same amount.
  const cos = Math.round(Math.cos((rotation * Math.PI) / 180)) / unit;
  const sin = Math.round(Math.sin((rotation * Math.PI) / 180)) / unit;
  const name = page.node.newFontDictionary("PageNumber", font.ref);
  page.pushOperators(
    // Tells screen readers that this is not part of the document's text.
    beginMarkedContent("Artifact"),
    pushGraphicsState(),
    // From here on, 0,0 is where the text starts, and y goes up.
    concatTransformationMatrix(cos, sin, -sin, cos, left, bottom),
    ...(background
      ? [setFillingRgbColor(1, 1, 1), rectangle(box.x - x, y - box.y - box.height, box.width, box.height), fill()]
      : []),
    setFillingRgbColor(...rgb(color)),
    beginText(),
    setFontAndSize(name, size),
    showText(font.encodeText(text)),
    endText(),
    popGraphicsState(),
    endMarkedContent(),
  );
}
