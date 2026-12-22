import { describe, expect, it } from "vitest";
import {
  formatPageRanges,
  pageRangeErrorMessage,
  parsePageRanges,
  rangeIndices,
  selectedPages,
  type PageRangeError,
  togglePage,
} from "./page-ranges";

const ok = (input: string, pageCount = 10) => {
  const result = parsePageRanges(input, pageCount);
  if (!result.ok) throw new Error(`expected "${input}" to parse, got ${JSON.stringify(result.error)}`);
  return result.ranges;
};

const err = (input: string, pageCount = 10): PageRangeError => {
  const result = parsePageRanges(input, pageCount);
  if (result.ok) throw new Error(`expected "${input}" to fail`);
  return result.error;
};

describe("parsePageRanges", () => {
  it("parses single pages and ranges into 0-based ranges, in typed order", () => {
    expect(ok("1-3, 5, 8-10")).toEqual([
      { start: 0, end: 2 },
      { start: 4, end: 4 },
      { start: 7, end: 9 },
    ]);
    expect(ok("5, 1")).toEqual([
      { start: 4, end: 4 },
      { start: 0, end: 0 },
    ]);
  });

  it("accepts an open end as 'to the last page'", () => {
    expect(ok("8-", 10)).toEqual([{ start: 7, end: 9 }]);
    expect(ok("10-", 10)).toEqual([{ start: 9, end: 9 }]);
  });

  it("ignores spaces and empty parts, and accepts semicolons and en/em dashes", () => {
    expect(ok("  2 - 4 ;; 6 , ")).toEqual([
      { start: 1, end: 3 },
      { start: 5, end: 5 },
    ]);
    expect(ok("1–2, 3—4")).toEqual([
      { start: 0, end: 1 },
      { start: 2, end: 3 },
    ]);
  });

  it("keeps duplicates and overlaps", () => {
    expect(ok("1, 1, 1-2")).toEqual([
      { start: 0, end: 0 },
      { start: 0, end: 0 },
      { start: 0, end: 1 },
    ]);
  });

  it("accepts a single-page range and the whole document", () => {
    expect(ok("3-3")).toEqual([{ start: 2, end: 2 }]);
    expect(ok("1-10", 10)).toEqual([{ start: 0, end: 9 }]);
    expect(ok("1", 1)).toEqual([{ start: 0, end: 0 }]);
  });

  it("rejects empty input", () => {
    expect(err("")).toEqual({ kind: "empty" });
    expect(err("  , ;")).toEqual({ kind: "empty" });
  });

  it("rejects page 0", () => {
    expect(err("0")).toEqual({ kind: "zero", token: "0" });
    expect(err("0-3")).toEqual({ kind: "zero", token: "0-3" });
    expect(err("2-0")).toEqual({ kind: "zero", token: "2-0" });
  });

  it("rejects negative numbers and leading dashes as syntax errors", () => {
    expect(err("-3")).toEqual({ kind: "syntax", token: "-3" });
    expect(err("1, -2")).toEqual({ kind: "syntax", token: "-2" });
  });

  it("rejects pages past the end", () => {
    expect(err("11", 10)).toEqual({ kind: "past-end", token: "11", page: 11 });
    expect(err("5-12", 10)).toEqual({ kind: "past-end", token: "5-12", page: 12 });
    expect(err("12-", 10)).toEqual({ kind: "past-end", token: "12-", page: 12 });
    expect(err("99999999999999999999", 10).kind).toBe("past-end");
  });

  it("rejects reversed ranges", () => {
    expect(err("5-3")).toEqual({ kind: "reversed", token: "5-3" });
  });

  it.each(["abc", "1-2-3", "1.5", "1 2", "--", "-", "one", "1-a", "+1", "1e2"])("rejects %j as syntax", (input) => {
    expect(err(input).kind).toBe("syntax");
  });

  it("reports the first problem only", () => {
    expect(err("1, x, 99")).toEqual({ kind: "syntax", token: "x" });
  });
});

describe("rangeIndices and selectedPages", () => {
  it("expands a range", () => {
    expect(rangeIndices({ start: 2, end: 5 })).toEqual([2, 3, 4, 5]);
    expect(rangeIndices({ start: 0, end: 0 })).toEqual([0]);
  });

  it("collects the distinct pages of overlapping ranges", () => {
    expect([...selectedPages(ok("1-3, 2, 5"))].sort()).toEqual([0, 1, 2, 4]);
  });
});

describe("formatPageRanges", () => {
  it("compacts runs and single pages, 1-based", () => {
    expect(formatPageRanges([0, 1, 2, 4])).toBe("1-3, 5");
    expect(formatPageRanges([4])).toBe("5");
    expect(formatPageRanges([3, 4])).toBe("4-5");
  });

  it("sorts and removes repeats", () => {
    expect(formatPageRanges([9, 0, 1, 1, 7])).toBe("1-2, 8, 10");
  });

  it("returns an empty string for no pages and ignores invalid indices", () => {
    expect(formatPageRanges([])).toBe("");
    expect(formatPageRanges([-1, 1.5, 2])).toBe("3");
  });

  it("round-trips through parsePageRanges", () => {
    const pages = new Set([0, 2, 3, 4, 9]);
    expect(selectedPages(ok(formatPageRanges(pages)))).toEqual(pages);
  });
});

describe("togglePage", () => {
  it.each([
    ["adds a page to empty text", "", 1, { text: "2", added: true, count: 1 }],
    ["adds a page in order", "4", 1, { text: "2, 4", added: true, count: 2 }],
    ["merges neighbours into a range", "1, 3", 1, { text: "1-3", added: true, count: 3 }],
    ["removes the only page", "2", 1, { text: "", added: false, count: 0 }],
    ["splits a range", "1-5", 2, { text: "1-2, 4-5", added: false, count: 4 }],
    ["handles an open-ended range", "3-", 4, { text: "3-4, 6-8", added: false, count: 5 }],
    ["removes a repeated page completely", "2, 2, 5", 1, { text: "5", added: false, count: 1 }],
    ["treats invalid text as no pages", "abc", 0, { text: "1", added: true, count: 1 }],
  ])("%s", (_name, text, index, expected) => {
    expect(togglePage(text, index, 8)).toEqual(expected);
  });
});

describe("pageRangeErrorMessage", () => {
  it("says what is wrong and how to fix it", () => {
    expect(pageRangeErrorMessage({ kind: "past-end", token: "12", page: 12 }, 10)).toBe(
      "Page 12 doesn't exist. This PDF has 10 pages.",
    );
    expect(pageRangeErrorMessage({ kind: "zero", token: "0" }, 1)).toContain("This PDF has 1 page.");
    expect(pageRangeErrorMessage({ kind: "reversed", token: "5-3" }, 10)).toContain("lower page number first");
    expect(pageRangeErrorMessage({ kind: "syntax", token: "abc" }, 10)).toContain('"abc"');
    expect(pageRangeErrorMessage({ kind: "empty" }, 10)).toContain("for example");
  });
});
