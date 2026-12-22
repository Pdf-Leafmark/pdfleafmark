import { describe, expect, it } from "vitest";
import { allowsCopy, emptyPages, joinPages, pageText, textDirection, textFileName, type TextRun } from "./extract-text";

/** An upright line of 12-point text at height y, ending the line. */
const line = (str: string, y: number, size = 12): TextRun => ({
  str,
  hasEOL: true,
  transform: [size, 0, 0, size, 50, y],
});

describe("pageText", () => {
  it("keeps each printed line on its own line", () => {
    expect(pageText([line("One", 700), line("Two", 686), line("Three", 672)])).toBe("One\nTwo\nThree");
  });

  it("joins the runs of one line and trims trailing spaces", () => {
    const run = (str: string, hasEOL = false): TextRun => ({ ...line(str, 700), hasEOL });
    expect(pageText([run("Hello"), run(" "), run("world"), run("  "), run("", true), line("Next", 686)])).toBe(
      "Hello world\nNext",
    );
  });

  it("adds one blank line at a clear gap, however large", () => {
    expect(pageText([line("A", 700), line("B", 686), line("C", 650), line("D", 636), line("E", 200)])).toBe(
      "A\nB\n\nC\nD\n\nE",
    );
  });

  it("does not add blank lines throughout double-spaced text", () => {
    expect(pageText([line("A", 700), line("B", 672), line("C", 644)])).toBe("A\nB\nC");
  });

  it("separates a large heading from the text below it", () => {
    expect(pageText([line("Title", 700, 34), line("Body", 650), line("More", 636)])).toBe("Title\n\nBody\nMore");
  });

  it("separates columns, where the text jumps back up the page", () => {
    expect(pageText([line("Left 1", 700), line("Left 2", 686), line("Right 1", 700), line("Right 2", 686)])).toBe(
      "Left 1\nLeft 2\nRight 1\nRight 2",
    );
    expect(
      pageText([line("L1", 700), line("L2", 686), line("L3", 672), line("R1", 700), line("R2", 686)]),
    ).toBe("L1\nL2\nL3\n\nR1\nR2");
  });

  it("measures gaps along the text's own direction on a sideways page", () => {
    // Text turned 90°: lines advance along x.
    const sideways = (str: string, x: number): TextRun => ({ str, hasEOL: true, transform: [0, 12, -12, 0, x, 50] });
    expect(pageText([sideways("A", 100), sideways("B", 114), sideways("C", 160)])).toBe("A\nB\n\nC");
  });

  it("does not guess gaps between lines that are not parallel", () => {
    const stamp: TextRun = { str: "DRAFT", hasEOL: true, transform: [8, 8, -8, 8, 300, 100] };
    expect(pageText([line("A", 700), stamp])).toBe("A\nDRAFT");
  });

  it("copes with zero-size text", () => {
    expect(pageText([line("A", 700, 0), line("B", 100, 0)])).toBe("A\nB");
  });

  it("keeps non-Latin text and drops control characters", () => {
    expect(pageText([line("বাংলা", 700), line("العربية", 686), line("日本\u0000語\u0007", 672)])).toBe(
      "বাংলা\nالعربية\n日本語",
    );
  });

  it("returns an empty string when there is no text", () => {
    expect(pageText([])).toBe("");
    expect(pageText([line("  ", 700), line("", 686)])).toBe("");
  });
});

describe("joinPages and emptyPages", () => {
  const pages = [
    { index: 2, text: "Third" },
    { index: 3, text: "" },
    { index: 0, text: "First\nline" },
    { index: 3, text: "" },
  ];

  it("joins pages in the given order and leaves out empty ones", () => {
    expect(joinPages(pages, { markers: false })).toBe("Third\n\nFirst\nline");
  });

  it("adds 1-based page markers", () => {
    expect(joinPages(pages, { markers: true })).toBe("--- Page 3 ---\nThird\n\n--- Page 1 ---\nFirst\nline");
  });

  it("lists pages without text once", () => {
    expect(emptyPages(pages)).toEqual([3]);
  });

  it("handles no pages", () => {
    expect(joinPages([], { markers: true })).toBe("");
    expect(emptyPages([])).toEqual([]);
  });
});

describe("textDirection", () => {
  it.each([
    [["Hello العربية"], "ltr"],
    [["", "12. العربية and English"], "rtl"],
    [["(1) שלום"], "rtl"],
    [["日本語"], "ltr"],
    [["123"], "ltr"],
    [[], "ltr"],
  ])("%j -> %s", (texts, direction) => {
    expect(textDirection(texts.map((text, index) => ({ index, text })))).toBe(direction);
  });
});

describe("textFileName", () => {
  it.each([
    ["report.pdf", "report.txt"],
    ["Report.PDF", "Report.txt"],
    ["a/b\\c:d.pdf", "a-b-c-d.txt"],
    [".pdf", "document.txt"],
  ])("%s -> %s", (from, to) => {
    expect(textFileName(from)).toBe(to);
  });
});

describe("allowsCopy", () => {
  it("allows unprotected PDFs and protected ones with the copy permission", () => {
    expect(allowsCopy(null)).toBe(true);
    expect(allowsCopy(new Set([0x04, 0x10]))).toBe(true);
  });

  it("refuses when the copy permission is missing", () => {
    expect(allowsCopy(new Set([0x04, 0x200]))).toBe(false);
    expect(allowsCopy(new Set())).toBe(false);
  });
});
