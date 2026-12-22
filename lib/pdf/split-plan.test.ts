import { describe, expect, it } from "vitest";
import { parsePageRanges, type PageRange } from "./page-ranges";
import { planSplit, safeBaseName } from "./split-plan";

function ranges(input: string, pageCount: number): PageRange[] {
  const result = parsePageRanges(input, pageCount);
  if (!result.ok) throw new Error("bad test input");
  return result.ranges;
}

describe("planSplit", () => {
  describe("every page", () => {
    it("makes one file per page with zero-padded names and a ZIP", () => {
      const plan = planSplit({ mode: "every-page", ranges: [], combine: true, pageCount: 12, fileName: "report.pdf" });
      expect(plan.groups).toHaveLength(12);
      expect(plan.groups[0]).toEqual([0]);
      expect(plan.groups[11]).toEqual([11]);
      expect(plan.names[0]).toBe("report-page-01.pdf");
      expect(plan.names[11]).toBe("report-page-12.pdf");
      expect(plan.zipName).toBe("report-split.zip");
    });

    it("needs no ZIP for a one-page PDF", () => {
      const plan = planSplit({ mode: "every-page", ranges: [], combine: false, pageCount: 1, fileName: "a.pdf" });
      expect(plan).toEqual({ groups: [[0]], names: ["a-page-1.pdf"], zipName: null });
    });

    it("ignores ranges", () => {
      const plan = planSplit({
        mode: "every-page",
        ranges: ranges("1", 3),
        combine: true,
        pageCount: 3,
        fileName: "a.pdf",
      });
      expect(plan.groups).toEqual([[0], [1], [2]]);
    });
  });

  describe("ranges in one PDF", () => {
    it("puts all ranges into one file, in typed order", () => {
      const plan = planSplit({
        mode: "ranges",
        ranges: ranges("5, 1-3", 10),
        combine: true,
        pageCount: 10,
        fileName: "report.pdf",
      });
      expect(plan.groups).toEqual([[4, 0, 1, 2]]);
      expect(plan.names).toEqual(["report-pages-1-3_5.pdf"]);
      expect(plan.zipName).toBeNull();
    });

    it("names a single range or page by itself", () => {
      const one = (input: string) =>
        planSplit({ mode: "ranges", ranges: ranges(input, 10), combine: true, pageCount: 10, fileName: "r.pdf" }).names;
      expect(one("2-4")).toEqual(["r-pages-2-4.pdf"]);
      expect(one("7")).toEqual(["r-page-7.pdf"]);
    });

    it("uses a generic name when the page list is long", () => {
      const plan = planSplit({
        mode: "ranges",
        ranges: ranges("1, 3, 5, 7, 9, 11, 13, 15, 17, 19, 21, 23, 25, 27", 30),
        combine: true,
        pageCount: 30,
        fileName: "r.pdf",
      });
      expect(plan.names).toEqual(["r-selected-pages.pdf"]);
    });
  });

  describe("one PDF per range", () => {
    it("makes one file per range and a ZIP", () => {
      const plan = planSplit({
        mode: "ranges",
        ranges: ranges("1-3, 5, 8-", 10),
        combine: false,
        pageCount: 10,
        fileName: "Report.PDF",
      });
      expect(plan.groups).toEqual([[0, 1, 2], [4], [7, 8, 9]]);
      expect(plan.names).toEqual(["Report-pages-1-3.pdf", "Report-page-5.pdf", "Report-pages-8-10.pdf"]);
      expect(plan.zipName).toBe("Report-split.zip");
    });

    it("gives repeated ranges distinct names", () => {
      const plan = planSplit({
        mode: "ranges",
        ranges: ranges("2, 2, 2", 5),
        combine: false,
        pageCount: 5,
        fileName: "a.pdf",
      });
      expect(plan.names).toEqual(["a-page-2.pdf", "a-page-2 (2).pdf", "a-page-2 (3).pdf"]);
      expect(new Set(plan.names).size).toBe(3);
    });

    it("needs no ZIP for a single range", () => {
      const plan = planSplit({ mode: "ranges", ranges: ranges("2-3", 5), combine: false, pageCount: 5, fileName: "a.pdf" });
      expect(plan.zipName).toBeNull();
    });
  });

  it("makes no output for no ranges", () => {
    for (const combine of [true, false]) {
      const plan = planSplit({ mode: "ranges", ranges: [], combine, pageCount: 5, fileName: "a.pdf" });
      expect(plan.groups).toEqual([]);
      expect(plan.names).toEqual([]);
    }
  });
});

describe("safeBaseName", () => {
  it.each([
    ["report.pdf", "report"],
    ["Report.PDF", "Report"],
    ["no extension", "no extension"],
    ["archive.tar.pdf", "archive.tar"],
    ["Résumé 履歴書.pdf", "Résumé 履歴書"],
    ["../../etc/passwd.pdf", "etc-passwd"],
    ["a\\b:c*d?e\"f<g>h|i.pdf", "a-b-c-d-e-f-g-h-i"],
    ["tab\there\nnew.pdf", "tab-here-new"],
    ["  many   spaces  .pdf", "many spaces"],
    ["evil\u202efdp.exe.pdf", "evil-fdp.exe"],
    [".pdf", "document"],
    ["   .pdf", "document"],
    ["...", "document"],
    ["", "document"],
  ])("%j -> %j", (input, expected) => {
    expect(safeBaseName(input)).toBe(expected);
  });

  it("caps long names", () => {
    expect(Array.from(safeBaseName(`${"a".repeat(300)}.pdf`))).toHaveLength(80);
    // Emoji are counted as one character each and never cut in half.
    const emoji = safeBaseName(`${"😀".repeat(100)}.pdf`);
    expect(Array.from(emoji)).toHaveLength(80);
    expect(emoji).toBe("😀".repeat(80));
  });
});
