import { describe, expect, it } from "vitest";
import { hasSpaceBetween, pageWords, readingScale, type RecognisedBlock } from "./page-words";

/** A paragraph for each list of lines. Each word is 10 pixels per letter. */
function block(paragraphs: string[][], confidence = 95): RecognisedBlock {
  return {
    paragraphs: paragraphs.map((lines) => ({
      lines: lines.map((line, n) => ({
        bbox: { x0: 0, y0: n * 20, x1: 500, y1: n * 20 + 15 },
        baseline: { x0: 0, y0: n * 20 + 12, x1: 500, y1: n * 20 + 12 },
        words: line.split(" ").map((text, i) => ({ text, confidence, bbox: { x0: i * 100, y0: 0, x1: i * 100 + text.length * 10, y1: 15 } })),
      })),
    })),
  };
}

describe("pageWords", () => {
  it("keeps lines and separates paragraphs", () => {
    const { text, lines, hardToRead } = pageWords([block([["Garden rules", "Close the gate."], ["Thank you"]])]);
    expect(text).toBe("Garden rules\nClose the gate.\n\nThank you");
    expect(lines).toHaveLength(3);
    expect(lines[1]).toEqual({
      height: 15,
      words: [
        { text: "Close", left: 0, right: 50, bottom: 35 },
        { text: "the", left: 100, right: 130, bottom: 35 },
        { text: "gate.", left: 200, right: 250, bottom: 35 },
      ],
    });
    expect(hardToRead).toBe(false);
  });

  it.each([
    // A line 500 wide in a box 25 tall that rises by 10: the line itself is 15 tall.
    ["rising", -10, 15, [24, 16]],
    ["falling", 10, 15, [16, 24]],
    ["too steep to be true", 20, 25, [25, 25]],
  ])("follows a line that is %s", (_, rise, height, bottoms) => {
    const word = (x0: number) => ({ text: "gate", confidence: 95, bbox: { x0, y0: 0, x1: x0 + 100, y1: 25 } });
    const line = { bbox: { x0: 0, y0: 0, x1: 500, y1: 25 }, baseline: { x0: 0, y0: 20, x1: 500, y1: 20 + rise }, words: [word(0), word(400)] };
    const [read] = pageWords([{ paragraphs: [{ lines: [line] }] }]).lines;
    expect(read.height).toBeCloseTo(height);
    expect(read.words.map(({ bottom }) => Math.round(bottom))).toEqual(bottoms);
  });

  it("writes Chinese and Japanese without spaces, but keeps them around other words", () => {
    expect(pageWords([block([["图 书馆 每 天 library 开门 。"]])]).text).toBe("图书馆每天 library 开门。");
    expect(pageWords([block([["コー ヒー を"]])]).text).toBe("コーヒーを");
  });

  it("leaves out noise, and lines that are only noise", () => {
    const noise = block([["~|"]], 12);
    expect(pageWords([noise])).toEqual({ lines: [], text: "", hardToRead: false });
    expect(pageWords([noise, block([["Real text"]])]).text).toBe("Real text");
  });

  it("reports pages that the engine was unsure about", () => {
    expect(pageWords([block([["Lost bo0ks"]], 60)]).hardToRead).toBe(true);
  });

  it("finds nothing on an empty page", () => {
    expect(pageWords([])).toEqual({ lines: [], text: "", hardToRead: false });
  });
});

describe("hasSpaceBetween", () => {
  it.each([
    ["the", "gate", true],
    ["开", "门", false],
    ["开", "gate", true],
    ["كتاب", "جديد", true],
  ])("%s|%s", (before, after, expected) => {
    expect(hasSpaceBetween(before, after)).toBe(expected);
  });
});

describe("readingScale", () => {
  it("reads normal pages at 300 dpi and limits very large ones", () => {
    expect(readingScale({ width: 595, height: 842 })).toBeCloseTo(300 / 72);
    const poster = { width: 2384, height: 3370 };
    const scale = readingScale(poster);
    expect(poster.width * scale * poster.height * scale).toBeCloseTo(12_000_000, -1);
  });
});
