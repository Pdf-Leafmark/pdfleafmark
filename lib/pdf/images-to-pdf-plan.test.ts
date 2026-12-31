import { describe, expect, it } from "vitest";
import {
  FULL_CROP,
  MAX_PER_PAGE,
  PAPER_GROUPS,
  finalSize,
  isCrop,
  isImageShape,
  isLayout,
  onePdfName,
  parsePerPage,
  planPages,
  separatePdfNames,
  sortImages,
  turnCrop,
  type ImageShape,
  type Layout,
} from "./images-to-pdf-plan";
import { ROTATIONS, normaliseRotation } from "./rotation";

const shape = (width: number, height: number, more: Partial<ImageShape> = {}): ImageShape => ({ width, height, rotation: 0, crop: null, ...more });
const layout = (more: Partial<Layout> = {}): Layout => ({ size: "a4", orientation: "auto", margin: "none", perPage: 1, ...more });
const WIDE = shape(400, 300);
const TALL = shape(300, 400);

describe("planPages", () => {
  it("gives each page the shape of its image, all equally long", () => {
    const [wide, tall] = planPages([WIDE, TALL], layout({ size: "fit" }));
    expect(wide.width).toBeCloseTo(841.89, 1);
    expect(wide.height).toBeCloseTo(631.42, 1);
    expect(tall.height).toBeCloseTo(841.89, 1);
    expect(wide.images).toEqual([{ index: 0, x: 0, y: 0, width: wide.width, height: wide.height }]);
  });

  it("adds the margin around an image that fits its page", () => {
    const [page] = planPages([WIDE], layout({ size: "fit", margin: "small" }));
    expect(page.width).toBeCloseTo(841.89 + 56, 1);
    expect(page.images[0]).toMatchObject({ x: 28, y: 28 });
  });

  it.each([
    ["auto", WIDE, true],
    ["auto", TALL, false],
    ["portrait", WIDE, false],
    ["landscape", TALL, true],
  ] as const)("orientation %s", (orientation, image, landscape) => {
    const [page] = planPages([image], layout({ orientation }));
    expect(page.width > page.height).toBe(landscape);
  });

  it.each(PAPER_GROUPS.flatMap(({ papers }) => papers.map(({ value }) => value)))("keeps every image on %s paper", (size) => {
    const shapes = Array.from({ length: 23 }, (_, i) => (i % 3 ? TALL : WIDE));
    for (const orientation of ["auto", "portrait", "landscape"] as const) {
      for (const margin of ["none", "small", "large"] as const) {
        for (const perPage of [1, 2, 3, 7, MAX_PER_PAGE]) {
          const pages = planPages(shapes, { size, orientation, margin, perPage });
          expect(pages).toHaveLength(Math.ceil(23 / perPage));
          expect(pages.flatMap(({ images }) => images.map(({ index }) => index))).toEqual(shapes.map((_, i) => i));
          const space = { none: 0, small: 28, large: 57 }[margin] - 0.001;
          for (const { width, height, images } of pages) {
            for (const [i, a] of images.entries()) {
              expect(a.width).toBeGreaterThan(0);
              expect(Math.min(a.x, a.y, width - a.x - a.width, height - a.y - a.height)).toBeGreaterThanOrEqual(space);
              for (const b of images.slice(i + 1)) {
                const apart = a.x + a.width < b.x || b.x + b.width < a.x || a.y + a.height < b.y || b.y + b.height < a.y;
                expect(apart).toBe(true);
              }
            }
          }
        }
      }
    }
  });

  it("puts two wide images below each other and two tall ones side by side", () => {
    const [wide] = planPages([WIDE, WIDE], layout({ perPage: 2 }));
    expect(wide.images[1].y).toBeGreaterThan(wide.images[0].y);
    const [tall] = planPages([TALL, TALL], layout({ perPage: 2 }));
    expect(tall.images[1].x).toBeGreaterThan(tall.images[0].x);
  });

  it("has no pages without images", () => {
    expect(planPages([], layout())).toEqual([]);
  });
});

describe("cropping and turning", () => {
  const crop = { left: 0.1, top: 0.2, right: 0.5, bottom: 0.9 };

  it("knows the final size", () => {
    expect(finalSize(shape(100, 200, { crop }))).toEqual({ width: 40, height: 140 });
    const { width, height } = finalSize(shape(100, 200, { crop, rotation: 90 }));
    expect([width, height]).toEqual([140, 40]);
  });

  it("turns the crop with the image", () => {
    const turned = turnCrop(crop, 90);
    expect(turned.left).toBeCloseTo(0.1);
    expect(turned.top).toBeCloseTo(0.1);
    expect(turned.right).toBeCloseTo(0.8);
    expect(turned.bottom).toBeCloseTo(0.5);
  });

  it.each(ROTATIONS)("turns back from %i degrees", (rotation) => {
    const back = turnCrop(turnCrop(crop, rotation), normaliseRotation(-rotation));
    for (const edge of ["left", "top", "right", "bottom"] as const) expect(back[edge]).toBeCloseTo(crop[edge]);
    expect(turnCrop(FULL_CROP, rotation)).toEqual(FULL_CROP);
  });
});

describe("parsePerPage", () => {
  it.each([["1", 1], [" 20 ", 20], ["03", 3]])("reads %j", (text, value) => expect(parsePerPage(text)).toBe(value));
  it.each(["", "0", "21", "-1", "1.5", "1x", "9999"])("refuses %j", (text) => expect(parsePerPage(text)).toBeNull());
});

describe("sortImages", () => {
  const image = (name: string, lastModified: number) => ({ file: { name, lastModified } });
  const images = [image("scan-10.jpg", 2), image("Scan-2.jpg", 3), image("a.jpg", 1)];
  it.each([
    ["name-up", ["a.jpg", "Scan-2.jpg", "scan-10.jpg"]],
    ["name-down", ["scan-10.jpg", "Scan-2.jpg", "a.jpg"]],
    ["date-up", ["a.jpg", "scan-10.jpg", "Scan-2.jpg"]],
    ["date-down", ["Scan-2.jpg", "scan-10.jpg", "a.jpg"]],
  ] as const)("%s", (order, names) => {
    expect(sortImages(images, order).map(({ file }) => file.name)).toEqual(names);
    expect(images[0].file.name).toBe("scan-10.jpg");
  });
});

describe("names", () => {
  it("names a single PDF after its only image", () => {
    expect(onePdfName(["IMG_1.HEIC"])).toBe("IMG_1.pdf");
    expect(onePdfName(["a.jpg", "b.jpg"])).toBe("images.pdf");
  });

  it("gives separate PDFs different and safe names", () => {
    expect(separatePdfNames(["a.jpg", "a.png", "../b.webp"], 1)).toEqual(["a.pdf", "a (2).pdf", "b.pdf"]);
    expect(separatePdfNames(Array.from({ length: 19 }, () => "a.jpg"), 2)).toHaveLength(10);
    expect(separatePdfNames(Array.from({ length: 19 }, () => "a.jpg"), 2)[0]).toBe("images-01.pdf");
  });
});

describe("guards", () => {
  it("checks layouts", () => {
    expect(isLayout(layout())).toBe(true);
    expect(isLayout(layout({ size: "fit" }))).toBe(true);
    for (const bad of [null, 1, {}, { ...layout(), size: "a9" }, { ...layout(), size: "toString" }, { ...layout(), margin: "huge" }, { ...layout(), orientation: "up" }, layout({ perPage: 0 }), layout({ perPage: 21 }), layout({ perPage: 1.5 })]) {
      expect(isLayout(bad)).toBe(false);
    }
  });

  it("checks images and crops", () => {
    expect(isImageShape(WIDE)).toBe(true);
    expect(isImageShape(shape(1, 1, { crop: FULL_CROP }))).toBe(true);
    for (const bad of [null, {}, shape(0, 1), shape(1, Number.NaN), { ...WIDE, rotation: 45 }, { ...WIDE, crop: undefined }]) {
      expect(isImageShape(bad)).toBe(false);
    }
    for (const bad of [null, 1, { ...FULL_CROP, right: 0 }, { ...FULL_CROP, left: -0.1 }, { ...FULL_CROP, bottom: 1.1 }, { ...FULL_CROP, top: "0" }]) {
      expect(isCrop(bad)).toBe(false);
    }
  });
});
