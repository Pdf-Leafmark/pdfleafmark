import { describe, expect, it } from "vitest";
import { findWords, isNearText, markWords, nearestWord, textLines, type MeasuredRun } from "./text-markup";

/** Text where every character is 10 wide. */
const run = (text: string, x: number, baseline: number, changes: Partial<MeasuredRun> = {}): MeasuredRun => ({
  text,
  x,
  baseline,
  size: 20,
  width: text.length * 10,
  rtl: false,
  ends: Array.from(text, (_, i) => (i + 1) * 10),
  ...changes,
});

const PAGE = [run("one two three", 50, 100), run("four five", 50, 130)];
const words = findWords(PAGE);
const texts = (runs: MeasuredRun[]) => findWords(runs).map((w) => w.text);

describe("findWords", () => {
  it("measures each word and numbers the lines", () => {
    expect(words.map(({ text, x, width, line }) => [text, x, width, line])).toEqual([
      ["one", 50, 30, 0],
      ["two", 90, 30, 0],
      ["three", 130, 50, 0],
      ["four", 50, 40, 1],
      ["five", 100, 40, 1],
    ]);
    expect(words[0].y).toBeLessThan(100);
    expect(words[0].y + words[0].height).toBeGreaterThan(100);
  });

  it("joins the pieces of a word, but not separate words", () => {
    expect(texts([run("gar", 0, 50), run("den plot", 30, 50)])).toEqual(["garden", "plot"]);
    expect(texts([run("one ", 0, 50), run("two", 40, 50)])).toEqual(["one", "two"]);
    expect(texts([run("one", 0, 50), run(" ", 30, 50), run("two", 40, 50)])).toEqual(["one", "two"]);
  });

  it("keeps columns apart", () => {
    const [left, right] = findWords([run("left", 0, 50), run("right", 300, 50)]);
    expect(left.line).not.toBe(right.line);
  });

  it("measures text that reads from right to left", () => {
    const found = findWords([run("אב גדה", 100, 50, { rtl: true })]);
    expect(found.map((w) => [w.x, w.width])).toEqual([[140, 20], [100, 30]]);
  });

  it("skips empty and broken pieces", () => {
    expect(findWords([run("  ", 0, 0), run("x", 0, 0, { size: 0 }), run("x", 0, 0, { width: Number.NaN })])).toEqual([]);
  });
});

describe("nearestWord", () => {
  it.each([
    [{ x: 95, y: 95 }, "two"],
    [{ x: 0, y: 125 }, "four"], // left margin: stays on the line
    [{ x: 500, y: 95 }, "three"],
    [{ x: 85, y: 95 }, "one"],
  ])("finds the word at %o", (point, text) => {
    expect(words[nearestWord(words, point)].text).toBe(text);
  });

  it("finds nothing on a page without words", () => {
    expect(nearestWord([], { x: 0, y: 0 })).toBe(-1);
  });
});

describe("isNearText", () => {
  it("is true on and beside text only", () => {
    expect(isNearText(words, { x: 95, y: 95 })).toBe(true);
    expect(isNearText(words, { x: 40, y: 95 })).toBe(true);
    expect(isNearText(words, { x: 95, y: 400 })).toBe(false);
    expect(isNearText([], { x: 0, y: 0 })).toBe(false);
  });
});

describe("markWords", () => {
  it("gives one rectangle per line, whichever way it was dragged", () => {
    const rects = markWords(words, 1, 3);
    expect(rects.map(({ x, width }) => [x, width])).toEqual([[90, 90], [50, 40]]);
    expect(markWords(words, 3, 1)).toEqual(rects);
  });
});

describe("textLines", () => {
  it("joins the words of each line", () => {
    expect(textLines(words).map((line) => line.text)).toEqual(["one two three", "four five"]);
  });
});
