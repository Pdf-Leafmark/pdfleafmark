import { describe, expect, it } from "vitest";
import {
  LADDER,
  MAX_TRIES,
  compressOptions,
  compressedNames,
  imageSize,
  isSmaller,
  parseTargetMb,
  percentSaved,
  searchLadder,
  type CompressChoices,
} from "./compress-plan";

const choices = (change: Partial<CompressChoices>): CompressChoices => ({
  level: "recommended",
  custom: { dpi: 200, quality: 85 },
  targetMb: 5,
  grayscale: false,
  removeMetadata: false,
  ...change,
});

describe("parseTargetMb", () => {
  it.each([["5", 5], [" 2.5 ", 2.5], ["2,5", 2.5], [".5", 0.5], ["300", 300], ["1.", 1]])("reads %j", (text, value) => {
    expect(parseTargetMb(text)).toBe(value);
  });

  it.each(["", "0", "0.05", "301", "-1", "5 MB", "1e2", "1.2.3", "abc", "."])("refuses %j", (text) => {
    expect(parseTargetMb(text)).toBeNull();
  });
});

describe("compressOptions", () => {
  it("leaves images alone for light", () => {
    expect(compressOptions(choices({ level: "light" }))).toMatchObject({ images: null, targetBytes: null });
  });

  it("goes from more to less detail", () => {
    expect(compressOptions(choices({})).images).toEqual({ dpi: 150, quality: 70 });
    expect(compressOptions(choices({ level: "smallest" })).images).toEqual({ dpi: 96, quality: 50 });
    expect(compressOptions(choices({ level: "custom" })).images).toEqual({ dpi: 200, quality: 85 });
  });

  it("uses decimal megabytes for a limit, and only for that level", () => {
    expect(compressOptions(choices({ level: "target-size", targetMb: 2.5 })).targetBytes).toBe(2_500_000);
    expect(compressOptions(choices({ targetMb: 2.5 })).targetBytes).toBeNull();
  });

  it("passes the extras on", () => {
    expect(compressOptions(choices({ grayscale: true, removeMetadata: true }))).toMatchObject({
      grayscale: true,
      removeMetadata: true,
    });
  });
});

describe("imageSize", () => {
  const A4 = 842;

  it("gives a full-page scan the chosen resolution", () => {
    const { width, height } = imageSize(2480, 3508, A4, 150);
    expect(height).toBe(1754);
    expect(width).toBe(1240);
  });

  it("never enlarges, and never goes below one pixel", () => {
    expect(imageSize(300, 200, A4, 150)).toEqual({ width: 300, height: 200 });
    expect(imageSize(10_000, 1, A4, 50)).toMatchObject({ height: 1 });
  });

  it("keeps every pixel without a limit, up to what a browser can draw", () => {
    expect(imageSize(4000, 3000, A4, null)).toEqual({ width: 4000, height: 3000 });
    const { width, height } = imageSize(10_000, 5000, A4, null);
    expect(width * height).toBeLessThanOrEqual(16_777_216);
    expect(width / height).toBeCloseTo(2, 2);
  });
});

describe("isSmaller and percentSaved", () => {
  it("wants at least 1%", () => {
    expect(isSmaller(1000, 989)).toBe(true);
    expect(isSmaller(1000, 990)).toBe(false);
    expect(isSmaller(1000, 1200)).toBe(false);
  });

  it("rounds, and stays between 0 and 99", () => {
    expect(percentSaved(1000, 280)).toBe(72);
    expect(percentSaved(1_000_000, 1)).toBe(99);
    expect(percentSaved(1000, 1100)).toBe(0);
  });
});

describe("searchLadder", () => {
  /** Step n of the ladder gives a file of 700 - 100n bytes. */
  const search = async (limit: number) => {
    const tried: number[] = [];
    const result = await searchLadder(
      LADDER,
      async (step) => {
        const index = LADDER.indexOf(step);
        tried.push(index);
        return 700 - 100 * index;
      },
      (size) => size <= limit,
    );
    return { result, tried };
  };

  it("finds the best step that fits", async () => {
    for (const size of [700, 600, 500, 400, 300, 200, 100]) {
      const { result, tried } = await search(size + 50);
      expect(result).toBe(size);
      expect(tried.length).toBeLessThanOrEqual(MAX_TRIES);
    }
  });

  it("returns the smallest result when none fits", async () => {
    expect((await search(50)).result).toBe(100);
  });

  it("works with one step and refuses none", async () => {
    expect(await searchLadder(LADDER.slice(-1), async () => 9, () => false)).toBe(9);
    await expect(searchLadder([], async () => 9, () => true)).rejects.toThrow();
  });

  it("is ordered from best to smallest", () => {
    for (let i = 1; i < LADDER.length; i++) {
      expect(LADDER[i].dpi).toBeLessThan(LADDER[i - 1].dpi!);
      expect(LADDER[i].quality).toBeLessThan(LADDER[i - 1].quality);
    }
  });
});

describe("compressedNames", () => {
  it("makes safe names that are all different", () => {
    expect(compressedNames(["a.pdf", "A/b.PDF", "a.pdf"])).toEqual([
      "a-compressed.pdf",
      "A-b-compressed.pdf",
      "a-compressed (2).pdf",
    ]);
  });
});
