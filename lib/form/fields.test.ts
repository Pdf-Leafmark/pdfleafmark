import { describe, expect, it } from "vitest";
import {
  changedField,
  clearAnswers,
  emptyAnswer,
  firstShownOption,
  fittingSize,
  inReadingOrder,
  isFillable,
  isFilled,
  missingFields,
  pressMargin,
  sameAnswer,
  shownText,
  takesAnswer,
  textSize,
  type DropdownField,
  type FormField,
  type ListField,
  type SignatureField,
  type TextField,
} from "./fields";

const box = (x: number, y: number, width = 100, height = 20) => ({ x, y, width, height });
const base = (id: string, page = 0, rect = box(0, 0)) => ({
  id, name: id, label: id, required: true, readOnly: false, undrawn: false, widgets: [{ page, rect }],
});
const check = (id: string, extra: Partial<FormField> = {}): FormField => ({ ...base(id), type: "check", ...extra }) as FormField;
const signature = (signed: boolean): SignatureField => ({ ...base("s"), type: "signature", signed });

const list = (count: number): ListField => ({
  ...base("l"), type: "list", multiple: true, fontSize: null, color: "#000000",
  options: Array.from({ length: count }, (_, i) => ({ value: String(i), label: `Option ${i}` })),
});

describe("what a field shows", () => {
  const dropdown: DropdownField = { ...base("d"), type: "dropdown", custom: true, fontSize: null, color: "#000000", options: [{ value: "uk", label: "United Kingdom" }] };
  const text: TextField = {
    ...base("t"), type: "text", multiline: false, password: false, maxLength: null, comb: false, fontSize: null, align: "left", dateFormat: null, color: "#000000",
  };

  it("uses labels, and hides passwords", () => {
    expect(shownText(dropdown, "uk")).toBe("United Kingdom");
    expect(shownText(dropdown, "Mars")).toBe("Mars");
    expect(shownText(text, "abc")).toBe("abc");
    expect(shownText({ ...text, password: true }, "abc")).toBe("***");
  });

  it("scrolls a long list to the first chosen option", () => {
    expect(firstShownOption(list(3), ["2"], 10, 40)).toBe(0);
    expect(firstShownOption(list(9), ["7", "5"], 10, 40)).toBe(5);
    expect(firstShownOption(list(9), [], 10, 40)).toBe(0);
  });

  it("compares answers", () => {
    expect(sameAnswer("a", "a")).toBe(true);
    expect(sameAnswer(["a", "b"], ["a", "b"])).toBe(true);
    expect(sameAnswer(["a"], ["a", "b"])).toBe(false);
    expect(sameAnswer(["b", "a"], ["a", "b"])).toBe(false);
    expect(sameAnswer("a", ["a"])).toBe(false);
    expect([emptyAnswer(list(1)), emptyAnswer(text)]).toEqual([[], ""]);
  });
});

describe("takesAnswer", () => {
  const text: TextField = {
    ...base("t"), type: "text", multiline: false, password: false, maxLength: 3, comb: false, fontSize: null, align: "left", dateFormat: null, color: "#000000",
  };
  const dropdown: DropdownField = { ...base("d"), type: "dropdown", custom: false, fontSize: null, color: "#000000", options: [{ value: "a", label: "A" }] };
  const box: FormField = { ...base("c"), type: "check", widgets: [{ page: 0, rect: { x: 0, y: 0, width: 9, height: 9 }, option: "On" }] };
  const sign: SignatureField = { ...base("s"), type: "signature", signed: false };

  it.each<[string, FormField, string | string[], boolean]>([
    ["text that fits", text, "abc", true],
    ["text that is too long", text, "abcd", false],
    ["several lines in one line", text, "a\nb", false],
    ["several lines", { ...text, multiline: true }, "a\nb", true],
    ["a list for text", text, ["a"], false],
    ["an option", dropdown, "a", true],
    ["no option", dropdown, "", true],
    ["an unknown option", dropdown, "b", false],
    ["a custom option", { ...dropdown, custom: true }, "b", true],
    ["a ticked box", box, "On", true],
    ["an unknown box", box, "Yes", false],
    ["several options", list(3), ["0", "2"], true],
    ["an option twice", list(3), ["0", "0"], false],
    ["an unknown list option", list(3), ["9"], false],
    ["several options where one is allowed", { ...list(3), multiple: false }, ["0", "2"], false],
    ["text for a list", list(3), "0", false],
    ["a signature", sign, "p1", false],
  ])("checks %s", (_, field, answer, fits) => {
    expect(takesAnswer(field, answer)).toBe(fits);
  });
});

describe("answers", () => {
  it("tells filled from empty", () => {
    expect([undefined, "", "  ", []].map(isFilled)).toEqual([false, false, false, false]);
    expect(["a", ["a"]].map(isFilled)).toEqual([true, true]);
  });

  it("leaves read-only and signed fields alone", () => {
    expect([check("a"), check("a", { readOnly: true }), signature(false), signature(true)].map(isFillable)).toEqual([
      true, false, true, false,
    ]);
  });

  it("finds the required fields that are empty", () => {
    const fields = [check("a"), check("b"), check("c", { required: false }), check("d", { readOnly: true })];
    expect(missingFields(fields, { a: "Yes" }).map(({ id }) => id)).toEqual(["b"]);
  });

  it("clears what can be filled in and keeps the rest", () => {
    const fields = [check("a"), check("b", { readOnly: true })];
    expect(clearAnswers(fields, { a: "Yes", b: "Yes" })).toEqual({ b: "Yes" });
    const same = { b: "Yes" };
    expect(clearAnswers(fields, same)).toBe(same);
  });

  it("finds a changed answer", () => {
    expect(changedField({ a: "1" }, { a: "1", b: "2" })).toBe("b");
    expect(changedField({ a: "1", b: "2" }, { a: "1" })).toBe("b");
    expect(changedField({ a: "1" }, { a: "1" })).toBeNull();
  });
});

describe("inReadingOrder", () => {
  it("goes by page, then line, then left to right", () => {
    const fields = [
      base("page 2", 1, box(0, 0)),
      base("second line", 0, box(0, 40)),
      base("right", 0, box(200, 0)),
      base("left, a little lower", 0, box(0, 4)),
      { ...base("nowhere"), widgets: [] },
    ];
    expect(inReadingOrder(fields).map(({ id }) => id)).toEqual(["left, a little lower", "right", "second line", "page 2"]);
  });
});

describe("textSize", () => {
  it("uses the PDF's size, or one that fits", () => {
    expect(textSize({ fontSize: 9 }, box(0, 0))).toBe(9);
    expect(textSize({ fontSize: null }, box(0, 0, 100, 10))).toBe(6.5);
    expect(textSize({ fontSize: null }, box(0, 0, 100, 60))).toBe(12);
    expect(textSize({ fontSize: null }, box(0, 0, 100, 2))).toBe(4);
    expect(textSize({ fontSize: null, multiline: true }, box(0, 0, 100, 12))).toBe(12);
  });
  it("ignores sizes that make no sense for the field", () => {
    expect(textSize({ fontSize: 40 }, box(0, 0, 100, 20))).toBe(18);
    expect(textSize({ fontSize: 62, multiline: true }, box(0, 0, 100, 90))).toBe(12);
    expect(textSize({ fontSize: 30, multiline: true }, box(0, 0, 100, 90))).toBe(30);
    expect(textSize({ fontSize: 10, multiline: true }, box(0, 0, 100, 15))).toBe(10);
  });
});

describe("fittingSize", () => {
  it("shrinks only as much as needed, and never to nothing", () => {
    expect(fittingSize(12, () => true)).toBe(12);
    expect(fittingSize(12, (size) => size <= 9.7)).toBe(9.5);
    expect(fittingSize(12, () => false)).toBe(4);
    expect(fittingSize(3, () => false)).toBe(3);
  });
});

describe("pressMargin", () => {
  const small = box(100, 100, 10, 10);
  it("grows a lone box to the wanted size", () => {
    expect(pressMargin(small, [], 40)).toBe(15);
    expect(pressMargin(box(0, 0, 50, 50), [], 40)).toBe(0);
  });
  it("stops halfway to a neighbour in any direction", () => {
    expect(pressMargin(small, [box(100, 120, 10, 10)], 40)).toBe(5);
    expect(pressMargin(small, [box(84, 100, 10, 10)], 40)).toBe(3);
    expect(pressMargin(small, [box(105, 105, 10, 10)], 40)).toBe(0);
  });
});
