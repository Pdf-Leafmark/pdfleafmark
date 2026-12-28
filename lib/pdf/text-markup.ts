// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Finds the words of a page and the ones between two points, so that highlights snap to text.
 * Pure TypeScript: the text and its measurements come from lib/browser/pdf-thumbnail.ts.
 *
 * Everything is measured on the page as shown, in points, from the top-left corner with y down.
 */
import type { Rect } from "./annotations";
import type { Point } from "./page-geometry";

/** A piece of horizontal text, in the order the PDF draws it. */
export interface MeasuredRun {
  text: string;
  /** Left end of the text, whichever way it reads. */
  x: number;
  baseline: number;
  size: number;
  width: number;
  /** Reads from right to left. */
  rtl: boolean;
  /** How far each character ends from where reading starts. One entry per UTF-16 unit. */
  ends: readonly number[];
}

export interface Word extends Rect {
  text: string;
  /** Words with the same number are next to each other on one line. */
  line: number;
}

/** Top and bottom of a word's box around its baseline, relative to the font size. */
const ABOVE = 0.92;
const BELOW = 0.26;
/** Pieces closer than this belong to one word; gaps wider than that start a new line (a column). */
const JOIN_GAP = 0.08;
const COLUMN_GAP = 2.5;

/** Every word of a page, in reading order. */
export function findWords(runs: readonly MeasuredRun[]): Word[] {
  const words: Word[] = [];
  let line = -1;
  let previous: { run: MeasuredRun; endsInWord: boolean } | null = null;
  for (const run of runs) {
    if (run.text.trim() === "" || !(run.size > 0) || !(run.width > 0)) continue;
    const gap = previous ? gapBetween(previous.run, run) : null;
    if (gap === null) line += 1;
    const pieces = splitWords(run);
    pieces.forEach(({ text, from, to }, i) => {
      const x = run.rtl ? run.x + run.width - to : run.x + from;
      const box = { x, y: run.baseline - run.size * ABOVE, width: to - from, height: run.size * (ABOVE + BELOW) };
      const last = words.at(-1);
      // Some PDFs draw one word in several pieces.
      const joins = i === 0 && gap !== null && gap < run.size * JOIN_GAP && previous?.endsInWord && !/^\s/.test(run.text);
      if (joins && last) Object.assign(last, union([last, box]), { text: last.text + text });
      else words.push({ ...box, text, line });
    });
    previous = { run, endsInWord: !/\s$/.test(run.text) };
  }
  return words;
}

/** The space between two pieces of one line, or null if they are not on the same line. */
function gapBetween(a: MeasuredRun, b: MeasuredRun): number | null {
  const size = Math.max(a.size, b.size);
  if (Math.abs(a.baseline - b.baseline) > size * 0.5) return null;
  const gap = Math.max(b.x - (a.x + a.width), a.x - (b.x + b.width));
  return gap > size * COLUMN_GAP || gap < -size ? null : gap;
}

function splitWords({ text, ends }: MeasuredRun): { text: string; from: number; to: number }[] {
  return [...text.matchAll(/\S+/g)].map((match) => {
    const [word] = match;
    const start = match.index;
    return { text: word, from: start === 0 ? 0 : ends[start - 1], to: ends[start + word.length - 1] };
  });
}

function union(rects: readonly Rect[]): Rect {
  const x = Math.min(...rects.map((r) => r.x));
  const y = Math.min(...rects.map((r) => r.y));
  return {
    x,
    y,
    width: Math.max(...rects.map((r) => r.x + r.width)) - x,
    height: Math.max(...rects.map((r) => r.y + r.height)) - y,
  };
}

/** Distance from a point to a rectangle along each axis; 0 inside it. */
const away = ({ x, y }: Point, rect: Rect): [number, number] => [
  Math.max(rect.x - x, 0, x - rect.x - rect.width),
  Math.max(rect.y - y, 0, y - rect.y - rect.height),
];

/** Being on the right line matters more than being close sideways. */
const LINE_WEIGHT = 4;

/** Index of the word nearest to a point, or -1 on a page without words. */
export function nearestWord(words: readonly Word[], point: Point): number {
  let nearest = -1;
  let shortest = Infinity;
  words.forEach((word, i) => {
    const [dx, dy] = away(point, word);
    const distance = Math.hypot(dx, dy * LINE_WEIGHT);
    if (distance < shortest) [nearest, shortest] = [i, distance];
  });
  return nearest;
}

/** Whether a point is on or right beside some text. Elsewhere, as on a scan, marks are drawn as boxes. */
export function isNearText(words: readonly Word[], point: Point): boolean {
  return words.some((word) => {
    const [dx, dy] = away(point, word);
    return dx <= word.height * 2 && dy <= word.height;
  });
}

/** One rectangle per line for the words from one index to another, in either direction. */
export function markWords(words: readonly Word[], from: number, to: number): Rect[] {
  const lines = new Map<number, Word[]>();
  for (const word of words.slice(Math.min(from, to), Math.max(from, to) + 1)) {
    lines.set(word.line, [...(lines.get(word.line) ?? []), word]);
  }
  return [...lines.values()].map(union);
}

/** The words of each line, for marking whole lines with the keyboard. */
export function textLines(words: readonly Word[]): { text: string; rect: Rect }[] {
  const lines = new Map<number, Word[]>();
  for (const word of words) lines.set(word.line, [...(lines.get(word.line) ?? []), word]);
  return [...lines.values()].map((line) => ({ text: line.map((w) => w.text).join(" "), rect: union(line) }));
}
