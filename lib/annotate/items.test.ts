import { describe, expect, it } from "vitest";
import {
  boundsOf,
  canMove,
  canResize,
  dragHandle,
  handlePoint,
  handlesOf,
  keepInside,
  moveItemBy,
  placeCard,
  rectBetween,
  type Item,
} from "./items";

const PAGE = { width: 600, height: 800 };
const at = { id: 1, page: 0 };
const stroke = { color: "#dc2626", thickness: 2 };
const box = { x: 100, y: 100, width: 80, height: 40 };

const highlight: Item = { ...at, kind: "highlight", rects: [box, { ...box, x: 50, y: 150 }], color: "#fde047", snapped: true };
const pen: Item = { ...at, kind: "pen", points: [{ x: 10, y: 10 }, { x: 30, y: 50 }], ...stroke };
const line: Item = { ...at, kind: "arrow", from: { x: 200, y: 50 }, to: { x: 100, y: 90 }, ...stroke };
const shape: Item = { ...at, kind: "rectangle", ...box, ...stroke };
const image: Item = { ...at, kind: "image", ...box, picture: "a", opacity: 1 };
const note: Item = { ...at, kind: "note", x: 10, y: 20, card: { x: 300, y: 300 }, text: "", opacity: 1 };
const text: Item = {
  ...at, kind: "text", ...box, text: "Hi", color: "#000000", size: 18, font: "Geist", bold: false, baseline: 0.9,
};

describe("boundsOf", () => {
  it.each([
    [highlight, { x: 50, y: 100, width: 130, height: 90 }],
    [pen, { x: 10, y: 10, width: 20, height: 40 }],
    [line, { x: 100, y: 50, width: 100, height: 40 }],
    [note, { x: 10, y: 20, width: 24, height: 24 }],
    [text, box],
  ])("surrounds item %#", (item, expected) => {
    expect(boundsOf(item)).toEqual(expected);
  });
});

describe("moveItemBy", () => {
  it.each([pen, line, shape, image, text, note, { ...highlight, snapped: false } as Item])("moves item %#", (item) => {
    const from = boundsOf(item);
    expect(boundsOf(moveItemBy(item, 5, 7, PAGE))).toEqual({ ...from, x: from.x + 5, y: from.y + 7 });
  });

  it("leaves a note's card where it is", () => {
    expect(moveItemBy(note, 100, 100, PAGE)).toMatchObject({ x: 110, y: 120, card: { x: 300, y: 300 } });
  });

  it("keeps marks on their words", () => {
    expect(canMove(highlight)).toBe(false);
    expect(moveItemBy(highlight, 5, 5, PAGE)).toBe(highlight);
  });

  it("keeps the middle of an item on the page", () => {
    expect(boundsOf(moveItemBy(shape, -9999, 9999, PAGE))).toMatchObject({ x: -40, y: 780 });
  });
});

describe("dragHandle", () => {
  it("offers the handles that make sense", () => {
    expect([highlight, note, text].map(canResize)).toEqual([false, false, false]);
    expect(handlesOf(text)).toEqual([]);
    expect(handlesOf(line)).toEqual(["from", "to"]);
    expect(handlesOf(shape)).toEqual(["corner"]);
    expect(handlePoint(shape, "corner")).toEqual({ x: 180, y: 140 });
    expect(handlePoint(line, "to")).toEqual({ x: 100, y: 90 });
  });

  it("stretches shapes and strokes, down to a smallest size", () => {
    expect(dragHandle(shape, "corner", 20, 10, PAGE)).toMatchObject({ width: 100, height: 50 });
    expect(dragHandle(shape, "corner", -500, -500, PAGE)).toMatchObject({ width: 8, height: 8 });
    expect(boundsOf(dragHandle(pen, "corner", 20, 0, PAGE))).toEqual({ x: 10, y: 10, width: 40, height: 40 });
    const flat = { ...pen, points: [{ x: 0, y: 5 }, { x: 10, y: 5 }] } as Item;
    expect(boundsOf(dragHandle(flat, "corner", 10, 0, PAGE))).toEqual({ x: 0, y: 5, width: 20, height: 0 });
  });

  it("stretches a mark that was drawn as a box", () => {
    const mark = { ...highlight, rects: [box], snapped: false } as Item;
    expect(dragHandle(mark, "corner", 20, 10, PAGE)).toMatchObject({ rects: [{ x: 100, y: 100, width: 100, height: 50 }] });
  });

  it("keeps a picture's proportions", () => {
    expect(dragHandle(image, "corner", 80, 0, PAGE)).toMatchObject({ width: 160, height: 80 });
    expect(dragHandle(image, "corner", 0, 40, PAGE)).toMatchObject({ width: 160, height: 80 });
    expect(dragHandle(image, "corner", -999, -999, PAGE)).toMatchObject({ width: 16, height: 8 });
  });

  it("moves one end of a line, inside the page", () => {
    expect(dragHandle(line, "to", 10, -999, PAGE)).toMatchObject({ from: { x: 200, y: 50 }, to: { x: 110, y: 0 } });
    expect(dragHandle(line, "corner", 10, 10, PAGE)).toBe(line);
    expect(dragHandle(note, "corner", 10, 10, PAGE)).toBe(note);
  });
});

describe("placing", () => {
  const card = { width: 200, height: 120 };

  it("puts a card beside its icon and inside the page", () => {
    expect(placeCard({ x: 100, y: 100 }, card, PAGE)).toEqual({ x: 136, y: 136 });
    expect(placeCard({ x: 560, y: 100 }, card, PAGE)).toEqual({ x: 348, y: 136 });
    expect(placeCard({ x: 100, y: 770 }, card, PAGE)).toEqual({ x: 136, y: 638 });
    expect(placeCard({ x: 150, y: 10 }, card, { width: 300, height: 800 })).toEqual({ x: 100, y: 46 });
  });

  it("copes with a card larger than the page", () => {
    expect(keepInside({ x: 50, y: 50 }, card, { width: 100, height: 100 })).toEqual({ x: 0, y: 0 });
  });

  it("makes a rectangle from any two corners", () => {
    expect(rectBetween({ x: 50, y: 10 }, { x: 20, y: 40 })).toEqual({ x: 20, y: 10, width: 30, height: 30 });
  });
});
