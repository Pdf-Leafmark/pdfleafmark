import { describe, expect, it } from "vitest";
import { looksLikePdf, moveItem, partitionBySizeLimit, partitionPdfFiles } from "./files";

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
