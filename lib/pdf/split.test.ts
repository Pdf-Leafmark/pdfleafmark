import { describe, expect, it, vi } from "vitest";
import { PDFDocument } from "pdf-lib";
import { SplitError, splitPdf } from "./split";
import { corruptPdf, makeEncryptedPdf, makeNumberedPdf, makePdf, notAPdf, pageWidths } from "./test-fixtures";

async function expectSplitError(promise: Promise<unknown>, reason: string) {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(SplitError);
  expect((error as SplitError).reason).toBe(reason);
}

const widthsOf = (parts: Uint8Array[]) => Promise.all(parts.map(pageWidths));

describe("splitPdf", () => {
  it("creates one PDF per group with the pages in the given order", async () => {
    const source = await makeNumberedPdf(100, 6);
    const { parts, sourcePageCount } = await splitPdf(source, [[0, 1, 2], [4], [5, 3]]);
    expect(sourcePageCount).toBe(6);
    expect(await widthsOf(parts)).toEqual([[100, 101, 102], [104], [105, 103]]);
  });

  it("splits every page into its own file", async () => {
    const source = await makeNumberedPdf(100, 4);
    const { parts } = await splitPdf(source, [[0], [1], [2], [3]]);
    expect(await widthsOf(parts)).toEqual([[100], [101], [102], [103]]);
  });

  it("allows a page in several outputs and twice in one output", async () => {
    const source = await makeNumberedPdf(100, 3);
    const { parts } = await splitPdf(source, [[0, 0], [0, 2]]);
    expect(await widthsOf(parts)).toEqual([
      [100, 100],
      [100, 102],
    ]);
  });

  it("works with a single-page PDF", async () => {
    const { parts } = await splitPdf(await makeNumberedPdf(100, 1), [[0]]);
    expect(await widthsOf(parts)).toEqual([[100]]);
  });

  it("keeps page sizes and rotation", async () => {
    const source = await makePdf([
      { width: 612, height: 792 },
      { width: 842, height: 595, rotate: 90 },
      { width: 300, height: 500, rotate: 270 },
    ]);
    const { parts } = await splitPdf(source, [[2, 1]]);
    const doc = await PDFDocument.load(parts[0]);
    expect(
      doc.getPages().map((p) => ({ width: p.getWidth(), height: p.getHeight(), rotation: p.getRotation().angle })),
    ).toEqual([
      { width: 300, height: 500, rotation: 270 },
      { width: 842, height: 595, rotation: 90 },
    ]);
  });

  it("handles a large page count, one file per page", async () => {
    const source = await makeNumberedPdf(100, 500);
    const groups = Array.from({ length: 500 }, (_, i) => [i]);
    const { parts } = await splitPdf(source, groups);
    expect(parts).toHaveLength(500);
    expect(await pageWidths(parts[499])).toEqual([599]);
  });

  it("reports progress once per output", async () => {
    const calls: Array<[number, number]> = [];
    await splitPdf(await makeNumberedPdf(100, 3), [[0], [1, 2]], {
      onProgress: (done, total) => calls.push([done, total]),
    });
    expect(calls).toEqual([
      [1, 2],
      [2, 2],
    ]);
  });

  it("does not change the input bytes", async () => {
    const source = await makeNumberedPdf(100, 3);
    const copy = source.slice();
    await splitPdf(source, [[0], [2]]);
    expect(source).toEqual(copy);
  });

  describe("errors", () => {
    it("rejects no groups and empty groups", async () => {
      const source = await makeNumberedPdf(100, 2);
      await expectSplitError(splitPdf(source, []), "empty");
      await expectSplitError(splitPdf(source, [[0], []]), "empty");
    });

    it("rejects pages that are not in the document", async () => {
      const source = await makeNumberedPdf(100, 3);
      await expectSplitError(splitPdf(source, [[3]]), "range");
      await expectSplitError(splitPdf(source, [[-1]]), "range");
      await expectSplitError(splitPdf(source, [[0.5]]), "range");
    });

    it("rejects a damaged file", async () => {
      await expectSplitError(splitPdf(corruptPdf(), [[0]]), "invalid");
    });

    it("rejects a file that is not a PDF", async () => {
      await expectSplitError(splitPdf(notAPdf(), [[0]]), "invalid");
    });

    it("rejects an empty file", async () => {
      await expectSplitError(splitPdf(new Uint8Array(), [[0]]), "invalid");
    });

    it("rejects a truncated file", async () => {
      // pdf-lib logs "Trying to parse invalid object" while it tries to recover; expected here.
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      try {
        const full = await makeNumberedPdf(100, 3);
        await expectSplitError(splitPdf(full.slice(0, 40), [[0]]), "invalid");
      } finally {
        warn.mockRestore();
      }
    });

    it("refuses an encrypted file instead of producing broken pages", async () => {
      await expectSplitError(splitPdf(await makeEncryptedPdf(), [[0]]), "encrypted");
    });
  });
});
