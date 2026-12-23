import { describe, expect, it } from "vitest";
import type { Rotation } from "./rotation";
import {
  MAX_STAMPS,
  clampFraction,
  isOpacity,
  isPlacement,
  placeStamps,
  shownSize,
  stampMatrix,
  type Box,
  type WatermarkPosition,
} from "./watermark-layout";

const PAGE = { width: 600, height: 800 };
const place = (position: WatermarkPosition, { page = PAGE, aspect = 4, scale = 0.5, angle = 0 } = {}) =>
  placeStamps(page, aspect, { scale, angle, position });
const centre = (cell: number, options?: Parameters<typeof place>[1]) => {
  const [{ x, y }] = place({ kind: "preset", cell }, options);
  return [Math.round(x), Math.round(y)];
};

describe("placeStamps", () => {
  it("sizes the longest side from the page's shorter side, in either direction", () => {
    expect(place({ kind: "preset", cell: 4 })[0]).toMatchObject({ width: 300, height: 75 });
    expect(place({ kind: "preset", cell: 4 }, { page: { width: 800, height: 600 } })[0]).toMatchObject({ width: 300 });
    expect(place({ kind: "preset", cell: 4 }, { aspect: 0.5 })[0]).toMatchObject({ width: 150, height: 300 });
  });

  it("puts presets in a 3x3 grid inside a margin", () => {
    // 300x75 watermark with a 30 point margin.
    expect([0, 1, 2].map((cell) => centre(cell))).toEqual([[180, 68], [300, 68], [420, 68]]);
    expect([3, 4, 5].map((cell) => centre(cell))).toEqual([[180, 400], [300, 400], [420, 400]]);
    expect([6, 7, 8].map((cell) => centre(cell))).toEqual([[180, 733], [300, 733], [420, 733]]);
  });

  it("keeps a turned watermark inside the margin", () => {
    expect(centre(0, { angle: 90 })).toEqual([68, 180]);
  });

  it("centres a watermark that is too big for an edge", () => {
    expect(centre(0, { scale: 1 })).toEqual([300, 105]);
  });

  it("places a dragged watermark by its centre", () => {
    expect(place({ kind: "free", x: 0.25, y: 1 })[0]).toMatchObject({ x: 150, y: 800 });
  });

  it("repeats over the whole page, corners included", () => {
    for (const angle of [0, 45, -30, 90]) {
      const stamps = place({ kind: "repeat" }, { scale: 0.3, angle });
      expect(stamps.length).toBeGreaterThan(8);
      expect(stamps).toContainEqual(expect.objectContaining({ x: 300, y: 400 }));
      for (const [x, y] of [[0, 0], [600, 0], [0, 800], [600, 800]]) {
        expect(Math.min(...stamps.map((s) => Math.hypot(s.x - x, s.y - y)))).toBeLessThan(235);
      }
    }
  });

  it("limits the number of repeats on very long pages and still reaches both ends", () => {
    const stamps = place({ kind: "repeat" }, { page: { width: 100, height: 14_400 }, scale: 0.1, aspect: 20 });
    expect(stamps.length).toBeLessThanOrEqual(MAX_STAMPS);
    expect(stamps.length).toBeGreaterThan(50);
    expect(Math.min(...stamps.map((s) => s.y))).toBeLessThan(300);
    expect(Math.max(...stamps.map((s) => s.y))).toBeGreaterThan(14_100);
  });
});

describe("stampMatrix", () => {
  const box: Box = { x: 10, y: 20, width: 600, height: 800 };
  /** Where a corner of the picture (0 or 1 on each axis) lands in the PDF. */
  const corner = (m: number[], u: number, v: number) =>
    [m[0] * u + m[2] * v + m[4], m[1] * u + m[3] * v + m[5]].map((n) => Math.round(n));

  /** How a viewer shows a PDF point: x and y from the top-left corner after the page's rotation. */
  function shown([px, py]: number[], rotation: Rotation) {
    const x = px - box.x;
    const y = py - box.y;
    if (rotation === 0) return [x, box.height - y];
    if (rotation === 90) return [y, x];
    if (rotation === 180) return [box.width - x, y];
    return [box.height - y, box.width - x];
  }

  it.each([0, 90, 180, 270] as const)("looks the same on a page turned by %i degrees", (rotation) => {
    const m = stampMatrix({ x: 200, y: 100, width: 80, height: 40 }, 0, box, rotation);
    expect(shown(corner(m, 0, 0), rotation)).toEqual([160, 120]); // bottom left
    expect(shown(corner(m, 1, 0), rotation)).toEqual([240, 120]); // bottom right
    expect(shown(corner(m, 0, 1), rotation)).toEqual([160, 80]); // top left
  });

  it("turns anticlockwise around the centre", () => {
    const m = stampMatrix({ x: 200, y: 100, width: 80, height: 40 }, 90, box, 0);
    expect(shown(corner(m, 0, 0), 0)).toEqual([220, 140]);
    expect(shown(corner(m, 1, 0), 0)).toEqual([220, 60]);
  });
});

describe("shownSize", () => {
  it("swaps the sides of a page on its side", () => {
    expect(shownSize(PAGE, 180)).toEqual(PAGE);
    expect(shownSize(PAGE, 90)).toEqual({ width: 800, height: 600 });
  });
});

describe("clampFraction", () => {
  it("keeps values from 0 to 1", () => {
    expect([-1, 0.3, 2].map(clampFraction)).toEqual([0, 0.3, 1]);
  });
});

describe("isPlacement and isOpacity", () => {
  const good = { scale: 0.5, angle: 45, position: { kind: "repeat" } };

  it.each([{ kind: "repeat" }, { kind: "preset", cell: 8 }, { kind: "free", x: 0, y: 1 }])(
    "accepts a $kind position",
    (position) => expect(isPlacement({ ...good, position })).toBe(true),
  );

  it.each([
    null,
    "repeat",
    { ...good, scale: 0 },
    { ...good, scale: 2 },
    { ...good, angle: Number.NaN },
    { ...good, position: null },
    { ...good, position: { kind: "preset", cell: 9 } },
    { ...good, position: { kind: "preset", cell: 1.5 } },
    { ...good, position: { kind: "free", x: 2, y: 0 } },
    { ...good, position: { kind: "elsewhere" } },
  ])("rejects bad placement %#", (value) => {
    expect(isPlacement(value)).toBe(false);
  });

  it("accepts an opacity above 0 and up to 1", () => {
    expect([1, 0.05].every(isOpacity)).toBe(true);
    expect([0, 1.1, Number.NaN, "1"].some(isOpacity)).toBe(false);
  });
});
