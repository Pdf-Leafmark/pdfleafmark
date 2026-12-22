import { describe, expect, it, vi } from "vitest";
import { PDFDocument } from "pdf-lib";
import { OrganizeError, organizePdf, type OrganizePage } from "./organize";
import type { Rotation } from "./rotation";
import { corruptPdf, makeEncryptedPdf, makeNumberedPdf, makePdf, notAPdf, pageWidths } from "./test-fixtures";

async function expectOrganizeError(promise: Promise<unknown>, reason: string) {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(OrganizeError);
  expect((error as OrganizeError).reason).toBe(reason);
}

const page = (source: number, rotate: Rotation = 0): OrganizePage => ({ kind: "page", source, rotate });
const blank = (sizeOf: number, rotate: Rotation = 0): OrganizePage => ({ kind: "blank", sizeOf, rotate });

async function describePages(bytes: Uint8Array) {
  const doc = await PDFDocument.load(bytes);
  return doc.getPages().map((p) => ({
    width: Math.round(p.getWidth()),
    height: Math.round(p.getHeight()),
    rotation: p.getRotation().angle,
    blank: p.node.Contents() === undefined,
  }));
}

describe("organizePdf", () => {
  it("reorders pages", async () => {
    const source = await makeNumberedPdf(100, 4);
    const result = await organizePdf(source, [page(3), page(0), page(2), page(1)]);
    expect(await pageWidths(result.bytes)).toEqual([103, 100, 102, 101]);
    expect(result.pageCount).toBe(4);
    expect(result.sourcePageCount).toBe(4);
  });

  it("repeats and leaves out pages", async () => {
    const source = await makeNumberedPdf(100, 4);
    const result = await organizePdf(source, [page(1), page(1), page(3)]);
    expect(await pageWidths(result.bytes)).toEqual([101, 101, 103]);
    expect(result.pageCount).toBe(3);
  });

  it("adds rotation to each page's own rotation", async () => {
    const source = await makePdf([{ width: 200 }, { width: 300, rotate: 90 }, { width: 400, rotate: 270 }]);
    const result = await organizePdf(source, [page(0, 90), page(1, 180), page(2, 90), page(1)]);
    expect((await describePages(result.bytes)).map((p) => p.rotation)).toEqual([90, 270, 0, 90]);
  });

  it("rotates a duplicate independently of the original", async () => {
    const source = await makeNumberedPdf(100, 1);
    const result = await organizePdf(source, [page(0), page(0, 180)]);
    expect((await describePages(result.bytes)).map((p) => p.rotation)).toEqual([0, 180]);
  });

  it("adds blank pages sized and turned like their model page", async () => {
    const source = await makePdf([
      { width: 612, height: 792 },
      { width: 842, height: 595, rotate: 90 },
    ]);
    const result = await organizePdf(source, [page(0), blank(0), blank(1), blank(1, 90)]);
    expect(await describePages(result.bytes)).toEqual([
      { width: 612, height: 792, rotation: 0, blank: false },
      { width: 612, height: 792, rotation: 0, blank: true },
      { width: 842, height: 595, rotation: 90, blank: true },
      { width: 842, height: 595, rotation: 180, blank: true },
    ]);
  });

  it("can produce only blank pages", async () => {
    const result = await organizePdf(await makeNumberedPdf(100, 2), [blank(1)]);
    expect(await describePages(result.bytes)).toEqual([{ width: 101, height: 400, rotation: 0, blank: true }]);
  });

  it("reports progress, ending at the total", async () => {
    const source = await makeNumberedPdf(100, 25);
    const onProgress = vi.fn();
    await organizePdf(
      source,
      Array.from({ length: 25 }, (_, i) => page(i)),
      { onProgress },
    );
    expect(onProgress.mock.calls).toEqual([
      [10, 26],
      [20, 26],
      [26, 26],
    ]);
  });

  it("rejects an empty page list", async () => {
    await expectOrganizeError(organizePdf(await makeNumberedPdf(100, 2), []), "empty");
  });

  it.each([
    ["a page past the end", [page(2)]],
    ["a negative page", [page(-1)]],
    ["a fractional page", [page(0.5)]],
    ["a blank sized like a missing page", [blank(5)]],
    ["an odd rotation", [page(0, 45 as Rotation)]],
  ])("rejects %s", async (_, pages) => {
    await expectOrganizeError(organizePdf(await makeNumberedPdf(100, 2), pages), "range");
  });

  it("rejects encrypted PDFs", async () => {
    await expectOrganizeError(organizePdf(await makeEncryptedPdf(), [page(0)]), "encrypted");
  });

  it("fails cleanly on corrupted files and non-PDFs", async () => {
    await expectOrganizeError(organizePdf(corruptPdf(), [page(0)]), "invalid");
    await expectOrganizeError(organizePdf(notAPdf(), [page(0)]), "invalid");
  });
});
