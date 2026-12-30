// SPDX-License-Identifier: AGPL-3.0-only
/** Turns what the OCR engine found on a page into lines of words and plain text. Pure TypeScript. */

/** A word and where it is, in pixels of the picture that was read. */
export interface OcrWord {
  text: string;
  left: number;
  right: number;
  /** Lower edge of its line at this word. */
  bottom: number;
}

export interface OcrLine {
  height: number;
  /** In reading order, so from right to left in Arabic. */
  words: OcrWord[];
}

/** What was read on one page. */
export interface OcrPage {
  /** 0-based page in the PDF. */
  index: number;
  /** Size of the picture that was read. It shows the whole page. */
  width: number;
  height: number;
  /** How far the picture was turned around its centre before reading, in radians, to straighten a crooked scan. */
  angle: number;
  lines: OcrLine[];
}

interface Bounds {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** The parts of tesseract.js's result that are used here. */
export interface RecognisedBlock {
  paragraphs: readonly {
    lines: readonly {
      bbox: Bounds;
      baseline: Bounds;
      words: readonly { text: string; confidence: number; bbox: Bounds }[];
    }[];
  }[];
}

/** Below this confidence (0-100) a "word" is nearly always a stain, a line or part of a picture. */
const MIN_WORD_CONFIDENCE = 30;

/** Pages with a lower average are reported as hard to read. Clean scans score 85 or more in every language. */
const GOOD_CONFIDENCE = 75;

/** Resolution to read at. Tesseract works best with 300 dots per inch. */
const READING_DPI = 300;

/** Largest picture to read. iPhones refuse canvases above 16.7 million pixels. */
const MAX_PIXELS = 12_000_000;

/** Pixels for each point of a page when it is read. Very large pages get fewer. */
export function readingScale({ width, height }: { width: number; height: number }): number {
  return Math.min(READING_DPI / 72, Math.sqrt(MAX_PIXELS / (width * height)));
}

// Chinese and Japanese characters and their punctuation. The long-vowel mark counts as neither script.
const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\u3000-\u303f\u30fc\uff00-\uffef]/u;

/** Whether there is a space between two neighbouring words. Chinese and Japanese are written without. */
export function hasSpaceBetween(before: string, after: string): boolean {
  return !(CJK.test([...before].at(-1) ?? "") && CJK.test([...after][0] ?? ""));
}

/**
 * Height of a line, and its lower edge at each position. The engine sometimes turns a straight page
 * a little (often with Arabic), so its lines may slope, and a line's box is then taller than the line.
 */
function lineEdge({ x0, x1, y0, y1 }: Bounds, baseline: Bounds): { height: number; bottomAt: (x: number) => number } {
  const slope = baseline.x1 > baseline.x0 ? (baseline.y1 - baseline.y0) / (baseline.x1 - baseline.x0) : 0;
  const drop = Math.abs(slope) * (x1 - x0);
  // A slope this steep is a wrong guess, usually on a very short line.
  if (drop > (y1 - y0) / 2) return { height: y1 - y0, bottomAt: () => y1 };
  return { height: y1 - y0 - drop, bottomAt: (x) => y1 - drop / 2 + slope * (x - (x0 + x1) / 2) };
}

const lineText = (words: readonly OcrWord[]): string =>
  words.reduce((text, word) => (text && hasSpaceBetween(text, word.text) ? `${text} ${word.text}` : text + word.text), "");

export interface PageWords {
  lines: OcrLine[];
  /** One line per printed line, with a blank line between paragraphs. "" if nothing was found. */
  text: string;
  /** True when the engine was unsure about much of the page. */
  hardToRead: boolean;
}

export function pageWords(blocks: readonly RecognisedBlock[]): PageWords {
  const lines: OcrLine[] = [];
  const paragraphs: string[] = [];
  let confidence = 0;
  let count = 0;
  for (const paragraph of blocks.flatMap((block) => block.paragraphs)) {
    const texts: string[] = [];
    for (const { bbox, baseline, words: found } of paragraph.lines) {
      const words = found.filter((word) => word.confidence >= MIN_WORD_CONFIDENCE && word.text.trim() !== "");
      if (words.length === 0) continue;
      for (const word of words) confidence += word.confidence;
      count += words.length;
      const { height, bottomAt } = lineEdge(bbox, baseline);
      const line: OcrLine = {
        height,
        words: words.map(({ text, bbox: { x0, x1 } }) => ({ text: text.trim(), left: x0, right: x1, bottom: bottomAt((x0 + x1) / 2) })),
      };
      lines.push(line);
      texts.push(lineText(line.words));
    }
    if (texts.length > 0) paragraphs.push(texts.join("\n"));
  }
  return { lines, text: paragraphs.join("\n\n"), hardToRead: count > 0 && confidence / count < GOOD_CONFIDENCE };
}
