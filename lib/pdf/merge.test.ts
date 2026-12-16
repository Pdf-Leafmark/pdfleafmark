import { describe, expect, it, vi } from "vitest";
import { PDFDocument } from "pdf-lib";
import { MergeError, mergePdfs } from "./merge";
import {
  corruptPdf,
  makeEncryptedPdf,
  makeNumberedPdf,
  makePdf,
  notAPdf,
  pageWidths,
} from "./test-fixtures";

async function expectMergeError(promise: Promise<unknown>, reason: string, fileIndex?: number) {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(MergeError);
  expect((error as MergeError).reason).toBe(reason);
  expect((error as MergeError).fileIndex).toBe(fileIndex);
}

describe("mergePdfs", () => {
  it("combines all pages, keeping file order and page order", async () => {
    const a = await makeNumberedPdf(100, 2);
    const b = await makeNumberedPdf(200, 1);
    const c = await makeNumberedPdf(300, 3);

    const { bytes, pageCount } = await mergePdfs([a, b, c]);

    expect(pageCount).toBe(6);
    expect(await pageWidths(bytes)).toEqual([100, 101, 200, 300, 301, 302]);
  });

  it("follows the order the files are given in", async () => {
    const a = await makeNumberedPdf(100, 1);
    const b = await makeNumberedPdf(200, 1);
    const { bytes } = await mergePdfs([b, a]);
    expect(await pageWidths(bytes)).toEqual([200, 100]);
  });

  it("allows the same file twice", async () => {
    const a = await makeNumberedPdf(100, 2);
    const { bytes } = await mergePdfs([a, a]);
    expect(await pageWidths(bytes)).toEqual([100, 101, 100, 101]);
  });

  it("works with a single file", async () => {
    const { bytes, pageCount } = await mergePdfs([await makeNumberedPdf(100, 3)]);
    expect(pageCount).toBe(3);
    expect(await pageWidths(bytes)).toEqual([100, 101, 102]);
  });

  it("keeps page sizes and rotation", async () => {
    const a = await makePdf([
      { width: 612, height: 792 },
      { width: 842, height: 595, rotate: 90 },
    ]);
    const b = await makePdf([{ width: 300, height: 500, rotate: 270 }]);

    const doc = await PDFDocument.load((await mergePdfs([a, b])).bytes);
    const pages = doc.getPages().map((p) => ({
      width: p.getWidth(),
      height: p.getHeight(),
      rotation: p.getRotation().angle,
    }));
    expect(pages).toEqual([
      { width: 612, height: 792, rotation: 0 },
      { width: 842, height: 595, rotation: 90 },
      { width: 300, height: 500, rotation: 270 },
    ]);
  });

  it("handles a large page count", async () => {
    const a = await makeNumberedPdf(100, 500);
    const b = await makeNumberedPdf(1000, 500);
    const { pageCount } = await mergePdfs([a, b]);
    expect(pageCount).toBe(1000);
  });

  it("reports progress once per file and once for writing the output", async () => {
    const calls: Array<[number, number]> = [];
    await mergePdfs([await makeNumberedPdf(100, 1), await makeNumberedPdf(200, 1)], {
      onProgress: (done, total) => calls.push([done, total]),
    });
    expect(calls).toEqual([
      [1, 3],
      [2, 3],
      [3, 3],
    ]);
  });

  it("does not change the input bytes", async () => {
    const a = await makeNumberedPdf(100, 1);
    const copy = a.slice();
    await mergePdfs([a, await makeNumberedPdf(200, 1)]);
    expect(a).toEqual(copy);
  });

  describe("errors", () => {
    it("rejects an empty list", async () => {
      await expectMergeError(mergePdfs([]), "empty");
    });

    it("names the damaged file", async () => {
      const good = await makeNumberedPdf(100, 1);
      await expectMergeError(mergePdfs([good, corruptPdf(), good]), "invalid", 1);
    });

    it("rejects a file that is not a PDF", async () => {
      await expectMergeError(mergePdfs([notAPdf()]), "invalid", 0);
    });

    it("rejects an empty file", async () => {
      await expectMergeError(mergePdfs([await makeNumberedPdf(100, 1), new Uint8Array()]), "invalid", 1);
    });

    it("rejects a truncated file", async () => {
      // pdf-lib logs "Trying to parse invalid object" while it tries to recover; expected here.
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      try {
        const full = await makeNumberedPdf(100, 3);
        await expectMergeError(mergePdfs([full.slice(0, 40)]), "invalid", 0);
      } finally {
        warn.mockRestore();
      }
    });

    it("names an encrypted file instead of producing a broken PDF", async () => {
      const good = await makeNumberedPdf(100, 1);
      await expectMergeError(mergePdfs([good, good, await makeEncryptedPdf()]), "encrypted", 2);
    });
  });
});
