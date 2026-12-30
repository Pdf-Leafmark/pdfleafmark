import { PDFDict, PDFDocument, PDFName, PDFRawStream, decodePDFRawStream } from "pdf-lib";
import { describe, expect, it } from "vitest";
import type { LabelGroup, NumberPlacement } from "./page-number-plan";
import { PageNumbersError, addPageNumbers } from "./page-numbers";
import { corruptPdf, makeEncryptedPdf, makeNumberedPdf, makePdf, notAPdf, pageWidths } from "./test-fixtures";

const placement: NumberPlacement = { edge: "bottom", side: "left", mirror: false, size: 10, margin: 30 };

const group = (labels: Record<number, string>, look: Partial<LabelGroup> = {}): LabelGroup => ({
  font: "Helvetica",
  color: "#ff0000",
  background: false,
  labels: Object.entries(labels).map(([page, text]) => ({ page: Number(page), text })),
  ...look,
});

const add = async (source: Uint8Array, groups: LabelGroup[], changes: Partial<NumberPlacement> = {}) =>
  PDFDocument.load((await addPageNumbers(source, { placement: { ...placement, ...changes }, groups })).bytes, {
    updateMetadata: false,
  });

/** The number written on a page, its transformation and the operators around it, or null. */
function written(doc: PDFDocument, index: number) {
  const contents = doc.getPage(index).node.Contents();
  if (!contents || !("size" in contents)) return null;
  const last = contents.lookup(contents.size() - 1, PDFRawStream);
  const code = Buffer.from(decodePDFRawStream(last).decode()).toString("latin1");
  const text = /<([0-9A-F]+)> Tj/i.exec(code);
  if (!code.includes("/Artifact BMC") || !text) return null;
  const matrix = /([-\d. ]+) cm/.exec(code)![1].trim().split(/\s+/).map((n) => Math.round(Number(n) * 100) / 100 + 0);
  return { text: Buffer.from(text[1], "hex").toString("latin1"), matrix, code };
}

const LINE = 370; // y of the text on a page that is 400 high, counted from the top

async function expectError(promise: Promise<unknown>, reason: string) {
  const error = await promise.catch((e: unknown) => e);
  expect(error).toBeInstanceOf(PageNumbersError);
  expect((error as PageNumbersError).reason).toBe(reason);
}

describe("addPageNumbers", () => {
  it("writes real text on the chosen pages and keeps order and sizes", async () => {
    const groups = [group({ 1: "i" }, { font: "Times" }), group({ 2: "Page 1 – é" }, { font: "Courier" })];
    const doc = await add(await makeNumberedPdf(300, 4), groups);
    expect([0, 1, 2, 3].map((i) => written(doc, i)?.text)).toEqual([undefined, "i", "Page 1 \x96 é", undefined]);
    expect(await pageWidths(await doc.save())).toEqual([300, 301, 302, 303]);
    const fonts = [1, 2].map((i) => {
      const dict = doc.getPage(i).node.Resources()!.lookup(PDFName.of("Font"), PDFDict);
      const name = dict.keys().find((key) => key.toString().startsWith("/PageNumber"))!;
      return dict.lookup(name, PDFDict).get(PDFName.of("BaseFont"))?.toString();
    });
    expect(fonts).toEqual(["/Times-Roman", "/Courier"]);
  });

  it("uses the colour, and a white box only when asked", async () => {
    const source = await makeNumberedPdf(300, 2);
    const doc = await add(source, [group({ 0: "1" }), group({ 1: "2" }, { background: true })]);
    expect(written(doc, 0)!.code).toContain("1 0 0 rg");
    expect(written(doc, 0)!.code).not.toContain(" re");
    expect(written(doc, 1)!.code).toMatch(/1 1 1 rg\s+[-\d. ]+ re\s+f\s+1 0 0 rg/);
  });

  it("measures the text to centre it and to align it right", async () => {
    const source = await makePdf([{ width: 300 }]);
    // Courier letters are 0.6 wide, so this text is 24 points.
    const label = group({ 0: "1234" }, { font: "Courier" });
    expect(written(await add(source, [label], { side: "centre" }), 0)!.matrix).toEqual([1, 0, 0, 1, 138, 30]);
    expect(written(await add(source, [label], { side: "right" }), 0)!.matrix).toEqual([1, 0, 0, 1, 246, 30]);
  });

  it("mirrors even pages", async () => {
    const label = group({ 0: "1", 1: "2" }, { font: "Courier" });
    const doc = await add(await makePdf([{ width: 300 }, { width: 300 }]), [label], { mirror: true });
    expect([0, 1].map((i) => written(doc, i)!.matrix[4])).toEqual([30, 264]);
  });

  it.each([
    [0, [1, 0, 0, 1, 30, 400 - LINE]],
    // The page is shown 400 wide and 300 high, so the text is 270 from its top.
    [90, [0, 1, -1, 0, 270, 30]],
    [180, [-1, 0, 0, -1, 270, LINE]],
    [270, [0, -1, 1, 0, 30, 370]],
  ] as const)("reads upright at the bottom left of a page turned by %i degrees", async (rotate, matrix) => {
    const doc = await add(await makePdf([{ width: 300, height: 400, rotate }]), [group({ 0: "1" })]);
    expect(written(doc, 0)!.matrix).toEqual(matrix);
  });

  it("uses the visible part of a cropped page", async () => {
    const source = await PDFDocument.create();
    source.addPage([600, 800]).setCropBox(100, 200, 300, 400);
    expect(written(await add(await source.save(), [group({ 0: "1" })]), 0)!.matrix.slice(4)).toEqual([130, 230]);
  });

  it("keeps the size in real points on pages with larger units", async () => {
    const source = await PDFDocument.create();
    source.addPage([600, 800]).node.set(PDFName.of("UserUnit"), source.context.obj(2));
    expect(written(await add(await source.save(), [group({ 0: "1" })]), 0)!.matrix).toEqual([0.5, 0, 0, 0.5, 15, 15]);
  });

  it("keeps form fields and document details, and stays small", async () => {
    const source = await PDFDocument.create();
    source.setTitle("Survey");
    const pages = Array.from({ length: 200 }, () => source.addPage([300, 400]));
    source.getForm().createTextField("person.name").addToPage(pages[0], { x: 20, y: 200, width: 100, height: 20 });
    const before = await source.save();
    const labels = Object.fromEntries(pages.map((_, i) => [i, `Page ${i + 1} of 200`]));
    const doc = await add(before, [group(labels)]);
    expect(doc.getTitle()).toBe("Survey");
    expect(doc.getForm().getTextField("person.name")).toBeDefined();
    expect((await doc.save()).length - before.length).toBeLessThan(200 * 400);
  });

  it("reports progress after reading and after saving", async () => {
    const steps: number[][] = [];
    const onProgress = (...step: number[]) => steps.push(step);
    await addPageNumbers(await makeNumberedPdf(100, 1), { placement, groups: [group({ 0: "1" })] }, { onProgress });
    expect(steps).toEqual([[1, 2], [2, 2]]);
  });

  it.each<[string, LabelGroup[], Partial<NumberPlacement>]>([
    ["no pages", [group({})], {}],
    ["a page past the end", [group({ 2: "3" })], {}],
    ["a page in two groups", [group({ 0: "1" }), group({ 0: "i" })], {}],
    ["letters that the fonts don't have", [group({ 0: "১" })], {}],
    ["a size of 0", [group({ 0: "1" })], { size: 0 }],
  ])("refuses %s", async (_, groups, changes) => {
    await expectError(add(await makeNumberedPdf(100, 2), groups, changes), "range");
  });

  it("refuses encrypted, corrupted and non-PDF files", async () => {
    const groups = [group({ 0: "1" })];
    await expectError(add(await makeEncryptedPdf(), groups), "encrypted");
    await expectError(add(corruptPdf(), groups), "invalid");
    await expectError(add(notAPdf(), groups), "invalid");
  });
});
