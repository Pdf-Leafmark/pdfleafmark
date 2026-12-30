import { describe, expect, it } from "vitest";
import {
  areLabelGroups,
  fillTemplate,
  formatNumber,
  isNumberPlacement,
  layoutLabel,
  parseStart,
  planNumbers,
  sideOnPage,
  type NumberPlacement,
  type NumberSection,
  type NumberStyle,
} from "./page-number-plan";

const section = (changes: Partial<NumberSection> = {}): NumberSection => ({
  pages: "1-10",
  style: "decimal",
  start: "1",
  format: "number",
  custom: "",
  font: "Helvetica",
  color: "#111111",
  background: false,
  ...changes,
});

/** "page: text" for every number, pages counted from 1. */
const texts = (sections: NumberSection[], pageCount = 10) =>
  planNumbers(sections, pageCount).groups.map(({ labels }) => labels.map(({ page, text }) => `${page + 1}: ${text}`));

const errors = (...sections: NumberSection[]) => planNumbers(sections, 10).errors;

describe("formatNumber", () => {
  it.each<[number, NumberStyle, string]>([
    [12, "decimal", "12"],
    [4, "roman-lower", "iv"],
    [1994, "roman-upper", "MCMXCIV"],
    [3999, "roman-lower", "mmmcmxcix"],
    [4000, "roman-lower", "4000"],
    [1, "letters-lower", "a"],
    [26, "letters-lower", "z"],
    [27, "letters-lower", "aa"],
    [52, "letters-upper", "AZ"],
    [53, "letters-upper", "BA"],
    [703, "letters-lower", "aaa"],
  ])("%i as %s is %s", (value, style, text) => {
    expect(formatNumber(value, style)).toBe(text);
  });
});

describe("fillTemplate", () => {
  it("fills in every number and total, and nothing else", () => {
    expect(fillTemplate("{n}/{total} {n} {x} $&", 2, 9, "roman-lower")).toBe("ii/ix ii {x} $&");
  });
});

describe("parseStart", () => {
  it.each([["1", 1], [" 42 ", 42], ["9999", 9999], ["0", null], ["10000", null], ["-1", null], ["1.5", null], ["", null], ["a", null]])(
    "%j is %s",
    (text, value) => expect(parseStart(text)).toBe(value),
  );
});

describe("planNumbers", () => {
  it("numbers every page", () => {
    expect(texts([section({ pages: "1-", format: "page-of" })], 3)).toEqual([["1: Page 1 of 3", "2: Page 2 of 3", "3: Page 3 of 3"]]);
  });

  it("starts counting after a cover that is left out, also in the total", () => {
    expect(texts([section({ pages: "2-4", format: "of" })])).toEqual([["2: 1 of 3", "3: 2 of 3", "4: 3 of 3"]]);
  });

  it("counts pages that are left out in between", () => {
    expect(texts([section({ pages: "7, 1-2", start: "5" })])).toEqual([["1: 5", "2: 6", "7: 11"]]);
  });

  it("numbers each section on its own", () => {
    const sections = [
      section({ pages: "2-4", style: "roman-lower" }),
      section({ pages: "9-", format: "custom", custom: "Draft {n} / {total}" }),
    ];
    expect(texts(sections)).toEqual([["2: i", "3: ii", "4: iii"], ["9: Draft 1 / 2", "10: Draft 2 / 2"]]);
  });

  it("keeps each section's look", () => {
    const { groups } = planNumbers([section({ pages: "1", font: "Times", color: "#dc2626", background: true })], 1);
    expect(groups).toEqual([{ font: "Times", color: "#dc2626", background: true, labels: [{ page: 0, text: "1" }] }]);
    expect(areLabelGroups(groups)).toBe(true);
  });

  it("reports pages that are in two sections, and still numbers the first one", () => {
    const sections = [section({ pages: "2-4" }), section({ pages: "4-10" })];
    expect(errors(...sections)).toEqual([{}, { pages: "Page 4 is already in section 1. Change one of them." }]);
    expect(texts(sections)[1]).toEqual([]);
  });

  it("reports ranges and start numbers that can't be used", () => {
    expect(errors(section({ pages: "" }))[0].pages).toMatch(/^Enter the pages/);
    expect(errors(section({ pages: "8-12" }))[0].pages).toBe("Page 12 doesn't exist. This PDF has 10 pages.");
    expect(errors(section({ start: "0" }))).toEqual([{ start: "Use a whole number from 1 to 9999." }]);
    expect(texts([section({ start: "x" })])).toEqual([[]]);
  });

  it("checks custom text only when it is used", () => {
    expect(errors(section({ custom: "Draft" }))).toEqual([{}]);
    expect(errors(section({ format: "custom", custom: "Draft" }))[0].custom).toMatch(/^Add \{n\}/);
    expect(errors(section({ format: "custom", custom: "পৃষ্ঠা {n}" }))[0].custom).toMatch(/^Only Western letters/);
    expect(errors(section({ format: "custom", custom: "Página {n} – été" }))).toEqual([{}]);
  });
});

const placement = (changes: Partial<NumberPlacement> = {}): NumberPlacement => ({
  edge: "bottom",
  side: "centre",
  mirror: false,
  size: 10,
  margin: 30,
  ...changes,
});
const A4 = { width: 600, height: 800 };

describe("sideOnPage", () => {
  it("swaps sides on even pages only when mirrored", () => {
    const right = placement({ side: "right" });
    expect([0, 1].map((page) => sideOnPage(right, page))).toEqual(["right", "right"]);
    expect([0, 1, 2].map((page) => sideOnPage({ ...right, mirror: true }, page))).toEqual(["right", "left", "right"]);
    expect(sideOnPage(placement({ side: "left", mirror: true }), 1)).toBe("right");
    expect(sideOnPage(placement({ mirror: true }), 1)).toBe("centre");
  });
});

describe("layoutLabel", () => {
  it("keeps the margin on every side", () => {
    const at = (changes: Partial<NumberPlacement>) => {
      const { x, y } = layoutLabel(A4, 0, 4, placement(changes)); // 40 points wide
      return [x, y];
    };
    expect(at({ side: "left" })).toEqual([30, 770]);
    expect(at({})).toEqual([280, 770]);
    expect(at({ side: "right" })).toEqual([530, 770]);
    expect(at({ edge: "top" })[1]).toBeCloseTo(37.2);
  });

  it("puts the box around the letters", () => {
    const { x, y, box } = layoutLabel(A4, 0, 4, placement());
    expect(box.x).toBeLessThan(x);
    expect(box.x + box.width).toBeGreaterThan(x + 40);
    expect(box.y).toBeLessThan(y - 7.2);
    expect(box.y + box.height).toBeGreaterThan(y);
  });

  it("shrinks text that is too wide, and margins that are too large, for the page", () => {
    const wide = layoutLabel(A4, 0, 100, placement());
    expect(wide.size).toBeCloseTo(5.4);
    expect(wide.x).toBeCloseTo(30);
    const tiny = layoutLabel({ width: 40, height: 20 }, 0, 1, placement({ size: 36, margin: 100, edge: "top" }));
    expect(tiny.y).toBeGreaterThan(0);
    expect(tiny.y).toBeLessThan(20);
  });
});

describe("validation", () => {
  it.each([
    null,
    { ...placement(), edge: "middle" },
    { ...placement(), side: "center" },
    { ...placement(), mirror: "yes" },
    { ...placement(), size: 0 },
    { ...placement(), size: NaN },
    { ...placement(), margin: -1 },
  ])("rejects bad placement %#", (value) => expect(isNumberPlacement(value)).toBe(false));

  const group = { font: "Times", color: "#111111", background: false, labels: [{ page: 0, text: "1" }] };
  it.each([
    "all",
    [null],
    [{ ...group, font: "Comic Sans" }],
    [{ ...group, color: "red" }],
    [{ ...group, background: 1 }],
    [{ ...group, labels: "1" }],
    [{ ...group, labels: [null] }],
    [{ ...group, labels: [{ page: -1, text: "1" }] }],
    [{ ...group, labels: [{ page: 0, text: "" }] }],
    [{ ...group, labels: [{ page: 0, text: "১" }] }],
    [{ ...group, labels: [{ page: 0, text: "1".repeat(1001) }] }],
  ])("rejects bad groups %#", (value) => expect(areLabelGroups(value)).toBe(false));

  it("accepts good ones", () => {
    expect(isNumberPlacement(placement())).toBe(true);
    expect(areLabelGroups([group])).toBe(true);
  });
});
