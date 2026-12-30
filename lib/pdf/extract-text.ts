// SPDX-License-Identifier: AGPL-3.0-only
/** Turns the text of a PDF's pages into what the extract tool shows, copies and downloads. Pure TypeScript. */
import { safeBaseName } from "./split-plan";

/** The text of one page. Empty when the page has no selectable text (for example a scan). */
export interface ExtractedPage {
  /** 0-based page in the source PDF. */
  index: number;
  text: string;
}

/** The parts of a pdf.js text item that are used here. */
export interface TextRun {
  str: string;
  /** True when a line ends after this run. */
  hasEOL: boolean;
  /** Text matrix [a, b, c, d, x, y]: (c, d) points up from the baseline and its length is the font size. */
  transform: ArrayLike<number>;
}

interface Line {
  text: string;
  /** Matrix of the line's first visible run, or null for a line of spaces. */
  matrix: ArrayLike<number> | null;
}

/** A gap this many times the usual line spacing (or the font size) counts as a blank line. */
const BLANK_LINE_FACTOR = 1.5;

// Control characters other than tab and newline: broken fonts can produce them, and they are never text.
const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f]/g;

/**
 * The text of one page: one line per printed line, with a blank line where the page has a clear
 * vertical gap or the text jumps back up (a new column). Lines are never joined into paragraphs,
 * because guessing goes wrong on lists, addresses and tables. Returns "" when there is no text.
 */
export function pageText(runs: readonly TextRun[]): string {
  const lines = toLines(runs).filter((line) => line.matrix !== null);
  const gaps = lines.map((line, i) => (i === 0 ? null : gapBetween(lines[i - 1], line)));
  const down = gaps.filter((gap) => gap !== null && gap > 0).sort((a, b) => a! - b!) as number[];
  const usual = down.length > 0 ? down[Math.floor((down.length - 1) / 2)] : 0;

  let text = "";
  lines.forEach((line, i) => {
    if (i > 0) {
      const gap = gaps[i];
      const limit = BLANK_LINE_FACTOR * Math.max(usual, fontSize(line));
      text += gap !== null && Math.abs(gap) > limit ? "\n\n" : "\n";
    }
    text += line.text;
  });
  return text;
}

function toLines(runs: readonly TextRun[]): Line[] {
  const lines: Line[] = [];
  let line: Line = { text: "", matrix: null };
  const end = () => {
    lines.push({ ...line, text: line.text.trimEnd() });
    line = { text: "", matrix: null };
  };
  for (const run of runs) {
    const str = run.str.replace(CONTROL, "");
    line.text += str;
    if (!line.matrix && str.trim() !== "") line.matrix = run.transform;
    if (run.hasEOL) end();
  }
  end();
  return lines;
}

const fontSize = ({ matrix }: Line) => (matrix ? Math.hypot(matrix[2], matrix[3]) : 0);

/** Distance from one line down to the next, whichever way the text is turned. Null if they are not parallel. */
function gapBetween(above: Line, below: Line): number | null {
  const [a, b] = [above.matrix, below.matrix];
  const [sizeA, sizeB] = [fontSize(above), fontSize(below)];
  if (!a || !b || sizeA === 0 || sizeB === 0) return null;
  const up = [a[2] / sizeA, a[3] / sizeA];
  const parallel = (up[0] * b[2] + up[1] * b[3]) / sizeB;
  if (parallel < 0.99) return null;
  return (a[4] - b[4]) * up[0] + (a[5] - b[5]) * up[1];
}

/** pdf.js's PermissionFlag.COPY: the bit of a protected PDF's permissions that allows copying text. */
const COPY_PERMISSION = 0x10;

/** Whether the PDF's own settings allow copying its text. Null permissions mean an unprotected PDF. */
export function allowsCopy(permissions: ReadonlySet<number> | null): boolean {
  return permissions === null || permissions.has(COPY_PERMISSION);
}

/** Joins pages with a blank line between them. Pages without text are left out. */
export function joinPages(pages: readonly ExtractedPage[], { markers }: { markers: boolean }): string {
  return pages
    .filter((page) => page.text !== "")
    .map((page) => (markers ? `--- Page ${page.index + 1} ---\n${page.text}` : page.text))
    .join("\n\n");
}

/** Letters of scripts that are written from right to left. */
export const RTL_LETTER = /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}]/u;

/**
 * Reading direction of the extracted text, from its first letter, as HTML's dir="auto" does.
 * dir="auto" itself freezes Chromium for seconds on a textarea holding a long document.
 */
export function textDirection(pages: readonly ExtractedPage[]): "ltr" | "rtl" {
  for (const { text } of pages) {
    const letter = /\p{L}/u.exec(text)?.[0];
    if (letter) return RTL_LETTER.test(letter) ? "rtl" : "ltr";
  }
  return "ltr";
}

/** 0-based indices of the pages that have no text, without repeats. */
export function emptyPages(pages: readonly ExtractedPage[]): number[] {
  return [...new Set(pages.filter((page) => page.text === "").map((page) => page.index))];
}

/** Download name for the text of an untrusted file name: "report.pdf" -> "report.txt". */
export function textFileName(pdfName: string): string {
  return `${safeBaseName(pdfName)}.txt`;
}
