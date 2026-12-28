import { describe, expect, it } from "vitest";
import {
  MAX_WATERMARK_IMAGE_BYTES,
  looksLikePdf,
  moveItem,
  partitionBySizeLimit,
  partitionPdfFiles,
  pickOnePdf,
  watermarkImageError,
} from "./files";

describe("looksLikePdf", () => {
  it("accepts the PDF MIME type or a .pdf extension", () => {
    expect(looksLikePdf({ name: "a.pdf", type: "" })).toBe(true);
    expect(looksLikePdf({ name: "A.PDF", type: "" })).toBe(true);
    expect(looksLikePdf({ name: "noext", type: "application/pdf" })).toBe(true);
  });

  it("rejects other files", () => {
    expect(looksLikePdf({ name: "photo.jpg", type: "image/jpeg" })).toBe(false);
    expect(looksLikePdf({ name: "pdf.txt", type: "text/plain" })).toBe(false);
  });
});

describe("partitionPdfFiles", () => {
  it("keeps order within each group", () => {
    const files = [
      { name: "1.pdf", type: "" },
      { name: "x.png", type: "image/png" },
      { name: "2.pdf", type: "" },
    ];
    const { pdfs, rejected } = partitionPdfFiles(files);
    expect(pdfs.map((f) => f.name)).toEqual(["1.pdf", "2.pdf"]);
    expect(rejected.map((f) => f.name)).toEqual(["x.png"]);
  });
});

describe("pickOnePdf", () => {
  const f = (name: string, size = 10) => ({ name, type: "", size });
  const pick = (...files: ReturnType<typeof f>[]) => pickOnePdf(files, 1024 * 1024, "rotates");

  it("opens a single PDF without a message", () => {
    expect(pick(f("a.pdf"))).toEqual({ file: f("a.pdf"), error: null });
  });

  it("opens the first PDF of several and says so", () => {
    const { file, error } = pick(f("x.png"), f("a.pdf"), f("b.pdf"));
    expect(file?.name).toBe("a.pdf");
    expect(error).toBe("This tool rotates one PDF at a time, so only a.pdf was opened.");
  });

  it("refuses other files and files over the limit", () => {
    expect(pick(f("x.png")).error).toBe("x.png is not a PDF. Choose a file that ends in .pdf.");
    expect(pick(f("x.png"), f("y.txt")).error).toBe("x.png, y.txt are not a PDF. Choose a file that ends in .pdf.");
    const big = pick(f("big.pdf", 1024 * 1024 + 1));
    expect(big.file).toBeNull();
    expect(big.error).toMatch(/^big\.pdf is over 1(\.0)? MB, the largest file this tool can open/);
  });
});

describe("moveItem", () => {
  it("moves an item up and down", () => {
    expect(moveItem(["a", "b", "c"], 2, 0)).toEqual(["c", "a", "b"]);
    expect(moveItem(["a", "b", "c"], 0, 1)).toEqual(["b", "a", "c"]);
  });

  it("ignores out-of-range moves and does not mutate the input", () => {
    const items = ["a", "b"];
    expect(moveItem(items, 0, -1)).toEqual(["a", "b"]);
    expect(moveItem(items, 1, 2)).toEqual(["a", "b"]);
    expect(items).toEqual(["a", "b"]);
  });
});

describe("partitionBySizeLimit", () => {
  const f = (name: string, size: number) => ({ name, size });

  it("accepts everything under the limit", () => {
    const files = [f("a", 10), f("b", 20)];
    expect(partitionBySizeLimit(files, 0, 30)).toEqual({ fits: files, tooBig: [] });
  });

  it("counts bytes already selected", () => {
    expect(partitionBySizeLimit([f("a", 10)], 25, 30)).toEqual({ fits: [], tooBig: [f("a", 10)] });
  });

  it("still takes smaller files after one that does not fit", () => {
    expect(partitionBySizeLimit([f("a", 10), f("huge", 100), f("b", 15)], 0, 30)).toEqual({
      fits: [f("a", 10), f("b", 15)],
      tooBig: [f("huge", 100)],
    });
  });

  it("handles an empty list", () => {
    expect(partitionBySizeLimit([], 0, 30)).toEqual({ fits: [], tooBig: [] });
  });
});

describe("watermarkImageError", () => {
  it.each([
    ["logo.png", "image/png"],
    ["photo.jpeg", "image/jpeg"],
    ["PHOTO.JPG", ""],
  ])("accepts %s", (name, type) => {
    expect(watermarkImageError({ name, type, size: 10 })).toBeNull();
  });

  it("refuses other files and very large images", () => {
    expect(watermarkImageError({ name: "a.svg", type: "image/svg+xml", size: 10 })).toContain("not a PNG or JPG");
    expect(watermarkImageError({ name: "a.heic", type: "", size: 10 })).toContain("not a PNG or JPG");
    expect(watermarkImageError({ name: "a.png", type: "image/png", size: MAX_WATERMARK_IMAGE_BYTES + 1 })).toContain("smaller image");
  });
});
