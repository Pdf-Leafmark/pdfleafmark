import { describe, expect, it } from "vitest";
import { fromPdfPoint, shownSize, toPdfPoint } from "./page-geometry";
import { ROTATIONS } from "./rotation";

const PAGE = { width: 800, height: 600 };

describe("shownSize", () => {
  it("swaps the sides of a page on its side", () => {
    expect(shownSize(PAGE, 180)).toEqual(PAGE);
    expect(shownSize(PAGE, 90)).toEqual({ width: 600, height: 800 });
  });
});

describe("toPdfPoint", () => {
  const box = { x: 10, y: 20, ...PAGE };
  const corners = { 0: [10, 620], 90: [10, 20], 180: [810, 20], 270: [810, 620] };

  it.each(ROTATIONS)("finds the shown top-left corner of a page turned by %i", (rotation) => {
    expect(toPdfPoint({ x: 0, y: 0 }, box, rotation)).toEqual(corners[rotation]);
  });

  it.each(ROTATIONS)("keeps points of a page turned by %i inside it", (rotation) => {
    const { width, height } = shownSize(box, rotation);
    const [x, y] = toPdfPoint({ x: width, y: height }, box, rotation);
    expect(x === 10 || x === 810).toBe(true);
    expect(y === 20 || y === 620).toBe(true);
  });
});

describe("fromPdfPoint", () => {
  it.each(ROTATIONS)("undoes toPdfPoint on a page turned by %i", (rotation) => {
    const box = { x: 10, y: 20, ...PAGE };
    const point = { x: 37, y: 512 };
    expect(fromPdfPoint(toPdfPoint(point, box, rotation), box, rotation)).toEqual(point);
  });
});
