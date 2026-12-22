import { describe, expect, it } from "vitest";
import { pagesByNumber, pagesByShape, turnPages, turnedCount, unturned } from "./rotate-plan";

const set = (...pages: number[]) => new Set(pages);

describe("turnPages", () => {
  it("turns only the given pages, left or right, without changing the input", () => {
    const start = unturned(3);
    expect(turnPages(start, set(0, 2), "right")).toEqual([90, 0, 90]);
    expect(turnPages(start, set(1), "left")).toEqual([0, 270, 0]);
    expect(start).toEqual([0, 0, 0]);
  });

  it("wraps around, and left undoes right", () => {
    expect(turnPages([270], set(0), "right")).toEqual([0]);
    expect(turnPages(turnPages([180], set(0), "right"), set(0), "left")).toEqual([180]);
  });
});

describe("turnedCount", () => {
  it("does not count pages turned all the way round", () => {
    let pages = unturned(2);
    for (let i = 0; i < 4; i++) pages = turnPages(pages, set(0), "right");
    expect(turnedCount(pages)).toBe(0);
    expect(turnedCount([90, 0, 180])).toBe(2);
  });
});

describe("pagesByNumber", () => {
  it("counts pages from 1", () => {
    expect(pagesByNumber("all", 3)).toEqual(set(0, 1, 2));
    expect(pagesByNumber("odd", 5)).toEqual(set(0, 2, 4));
    expect(pagesByNumber("even", 5)).toEqual(set(1, 3));
    expect(pagesByNumber("even", 1)).toEqual(set());
  });
});

describe("pagesByShape", () => {
  const tall = { width: 595, height: 842 };
  const wide = { width: 842, height: 595 };
  const square = { width: 500, height: 500 };

  it("sorts pages by shape; square and unreadable pages are neither", () => {
    const sizes = [tall, wide, square, null];
    expect(pagesByShape("portrait", sizes, unturned(4))).toEqual(set(0));
    expect(pagesByShape("landscape", sizes, unturned(4))).toEqual(set(1));
  });

  it("goes by how pages look after the turns made so far", () => {
    expect(pagesByShape("landscape", [tall, wide, tall], [90, 270, 180])).toEqual(set(0));
    expect(pagesByShape("portrait", [tall, wide, tall], [90, 270, 180])).toEqual(set(1, 2));
  });
});
