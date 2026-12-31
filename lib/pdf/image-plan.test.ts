import { describe, expect, it } from "vitest";
import {
  MAX_PIXELS_COMPUTER,
  MAX_PIXELS_PHONE,
  imageNames,
  imagesZipName,
  longImageName,
  longImageSize,
  pageImageSize,
  readResolution,
  type ResolutionChoice,
} from "./image-plan";

const A4 = { width: 595.28, height: 841.89 };
const LANDSCAPE = { width: 841.89, height: 595.28 };
const dpi = (value: number) => ({ by: "dpi", value }) as const;
const wide = (value: number) => ({ by: "width", value }) as const;

describe("readResolution", () => {
  const choice = (changes: Partial<ResolutionChoice>): ResolutionChoice => ({
    preset: "custom",
    by: "dpi",
    dpi: "200",
    width: "1920",
    ...changes,
  });

  it("uses the presets, whatever was typed", () => {
    expect(readResolution(choice({ preset: "screen", dpi: "x" }))).toEqual(dpi(96));
    expect(readResolution(choice({ preset: "standard" }))).toEqual(dpi(150));
    expect(readResolution(choice({ preset: "print" }))).toEqual(dpi(300));
  });

  it("reads the typed number that is in use", () => {
    expect(readResolution(choice({ width: "" }))).toEqual(dpi(200));
    expect(readResolution(choice({ by: "width", dpi: "" }))).toEqual(wide(1920));
    expect(readResolution(choice({ dpi: " 36 " }))).toEqual(dpi(36));
    expect(readResolution(choice({ dpi: "600" }))).toEqual(dpi(600));
  });

  it.each(["", "35", "601", "-100", "150.5", "1e2", "abc", "99999999"])("refuses %j as DPI", (text) => {
    expect(readResolution(choice({ dpi: text }))).toBeNull();
  });

  it.each(["15", "8001"])("refuses a width of %s", (text) => {
    expect(readResolution(choice({ by: "width", width: text }))).toBeNull();
  });
});

describe("pageImageSize", () => {
  it("follows the DPI", () => {
    expect(pageImageSize(A4, dpi(150), MAX_PIXELS_COMPUTER)).toMatchObject({ width: 1240, height: 1754, reduced: false });
    expect(pageImageSize(A4, dpi(300), MAX_PIXELS_PHONE)).toMatchObject({ width: 2480, height: 3508, reduced: false });
  });

  it("gives every page exactly the chosen width", () => {
    expect(pageImageSize(A4, wide(1920), MAX_PIXELS_COMPUTER)).toMatchObject({ width: 1920, height: 2715 });
    expect(pageImageSize(LANDSCAPE, wide(1920), MAX_PIXELS_COMPUTER)).toMatchObject({ width: 1920, height: 1358 });
  });

  it("makes pages that are too large fit", () => {
    const { width, height, reduced } = pageImageSize(A4, dpi(600), MAX_PIXELS_PHONE);
    expect(reduced).toBe(true);
    expect(width * height).toBeLessThan(4096 * 4096);
    expect(width * height).toBeGreaterThan(MAX_PIXELS_PHONE * 0.99);
    expect(width / height).toBeCloseTo(A4.width / A4.height, 2);
    const strip = pageImageSize({ width: 10, height: 14_400 }, dpi(600), MAX_PIXELS_COMPUTER);
    expect(strip.height).toBe(32_000);
    expect(strip.reduced).toBe(true);
  });

  it("never makes an empty image", () => {
    expect(pageImageSize({ width: 0.1, height: 3 }, dpi(36), MAX_PIXELS_COMPUTER)).toMatchObject({ width: 1, height: 2 });
  });
});

describe("longImageSize", () => {
  it("puts pages below each other, as wide as the widest", () => {
    const { width, height, parts, fits } = longImageSize([A4, LANDSCAPE], dpi(72), MAX_PIXELS_COMPUTER);
    expect(width).toBe(842);
    expect(parts.map(({ top, width: w, height: h }) => [top, w, h])).toEqual([
      [0, 842, 1191],
      [1191, 842, 595],
    ]);
    expect(height).toBe(1786);
    expect(fits).toBe(2);
  });

  it("counts how many pages fit", () => {
    const pages = Array.from({ length: 50 }, () => A4);
    // 1240 x 1754 pixels each: 18 stay under 32,000 pixels in height, 7 under 16.7 million in all.
    expect(longImageSize(pages, dpi(150), MAX_PIXELS_COMPUTER).fits).toBe(18);
    expect(longImageSize(pages, dpi(150), MAX_PIXELS_PHONE).fits).toBe(7);
    expect(longImageSize(pages, dpi(600), MAX_PIXELS_PHONE).fits).toBe(0);
  });
});

describe("names", () => {
  it("pads page numbers to the length of the document", () => {
    expect(imageNames("report.pdf", [0, 9], 120, "png")).toEqual(["report-page-001.png", "report-page-010.png"]);
    expect(imageNames("report.pdf", [2], 3, "jpg")).toEqual(["report-page-3.jpg"]);
  });

  it("makes untrusted file names safe", () => {
    expect(imageNames("../a/b.pdf", [0], 1, "png")).toEqual(["a-b-page-1.png"]);
    expect(longImageName("report.pdf", "jpg")).toBe("report.jpg");
    expect(imagesZipName("report.pdf")).toBe("report-images.zip");
  });
});
