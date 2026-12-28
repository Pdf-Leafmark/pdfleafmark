import { PDFDict, PDFDocument, PDFName, PDFRawStream, decodePDFRawStream } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { corruptPdf, makeEncryptedPdf, makeNumberedPdf, makePdf, notAPdf, pageWidths } from "./test-fixtures";
import { WatermarkError, watermarkPdf, type WatermarkSettings } from "./watermark";

/** A 2x1 pixel PNG with a transparent pixel. */
const PNG = Uint8Array.from(
  Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAEUlEQVR4nGOQ9bvxX9bvBgMAECwDhszkBKwAAAAASUVORK5CYII=", "base64"),
);

const settings = (changes: Partial<WatermarkSettings> = {}): WatermarkSettings => ({
  placement: { scale: 0.5, angle: 0, position: { kind: "preset", cell: 4 } },
  opacity: 0.3,
  pages: [0],
  ...changes,
});

/** The matrix of every stamp on a page, read from the last content stream. */
function stamps(doc: PDFDocument, index: number): number[][] {
  const contents = doc.getPage(index).node.Contents();
  if (!contents || !("size" in contents)) return [];
  const last = contents.lookup(contents.size() - 1, PDFRawStream);
  const text = Buffer.from(decodePDFRawStream(last).decode()).toString("latin1");
  return [...text.matchAll(/([-\d. ]+) cm\s+\/Watermark\S* Do/g)].map((m) => m[1].trim().split(/\s+/).map(Number));
}

const mark = async (source: Uint8Array, changes?: Partial<WatermarkSettings>) =>
  PDFDocument.load((await watermarkPdf(source, PNG, settings(changes))).bytes, { updateMetadata: false });

async function expectError(promise: Promise<unknown>, reason: string) {
  const error = await promise.catch((e: unknown) => e);
  expect(error).toBeInstanceOf(WatermarkError);
  expect((error as WatermarkError).reason).toBe(reason);
}

describe("watermarkPdf", () => {
  it("marks only the chosen pages and keeps order and sizes", async () => {
    const result = await watermarkPdf(await makeNumberedPdf(100, 4), PNG, settings({ pages: [1, 3] }));
    expect(result.pageCount).toBe(4);
    expect(await pageWidths(result.bytes)).toEqual([100, 101, 102, 103]);
    const doc = await PDFDocument.load(result.bytes);
    expect([0, 1, 2, 3].map((i) => stamps(doc, i).length)).toEqual([0, 1, 0, 1]);
  });

  it("draws the watermark in the middle at the chosen size and opacity", async () => {
    const doc = await mark(await makePdf([{ width: 400, height: 600 }]));
    // 200x100, centred on 200,300.
    expect(stamps(doc, 0)).toEqual([[200, 0, 0, 100, 100, 250]]);
    const states = doc.getPage(0).node.Resources()!.lookup(PDFName.of("ExtGState"), PDFDict);
    expect(states.lookup(states.keys()[0], PDFDict).get(PDFName.of("ca"))?.toString()).toBe("0.3");
  });

  it("stays upright on a rotated page", async () => {
    const doc = await mark(await makePdf([{ width: 400, height: 600, rotate: 90 }]));
    const [[a, b, c, d]] = stamps(doc, 0);
    expect([a, b, c, d].map(Math.round).map((n) => n + 0)).toEqual([0, 200, -100, 0]);
  });

  it("uses the visible part of a cropped page", async () => {
    const source = await PDFDocument.create();
    source.addPage([400, 600]).setCropBox(100, 200, 200, 1000); // sticks out at the top
    const doc = await mark(await source.save());
    // The visible part is 200x400 at 100,200, so its middle is 200,400.
    expect(stamps(doc, 0)).toEqual([[100, 0, 0, 50, 150, 375]]);
  });

  it("copes with a page box that has swapped corners, no size, or no overlap", async () => {
    const source = await PDFDocument.create();
    source.addPage([400, 600]).node.set(PDFName.of("MediaBox"), source.context.obj([400, 600, 0, 0]));
    source.addPage([400, 600]).node.set(PDFName.of("MediaBox"), source.context.obj([0, 0, 0, 0]));
    source.addPage([400, 600]).node.set(PDFName.of("CropBox"), source.context.obj([900, 900, 950, 950]));
    const doc = await mark(await source.save(), { pages: [0, 1, 2] });
    expect(stamps(doc, 0)).toEqual([[200, 0, 0, 100, 100, 250]]);
    expect(stamps(doc, 1)).toEqual([[306, 0, 0, 153, 153, 319.5]]);
    expect(stamps(doc, 2)).toEqual([[200, 0, 0, 100, 100, 250]]);
  });

  it("repeats one shared picture, so the file stays small", async () => {
    const source = await makeNumberedPdf(400, 3);
    const placement = { scale: 0.3, angle: 45, position: { kind: "repeat" } } as const;
    const doc = await mark(source, { placement, pages: [0, 1, 2] });
    expect(stamps(doc, 2).length).toBeGreaterThan(8);
    const pictures = doc.context
      .enumerateIndirectObjects()
      .filter(([, o]) => o instanceof PDFRawStream && o.dict.get(PDFName.of("Subtype"))?.toString() === "/Image");
    // The picture and its transparency mask.
    expect(pictures).toHaveLength(2);
  });

  it("keeps bookmarks, filled form fields and document details", async () => {
    const source = await PDFDocument.create();
    const page = source.addPage([300, 400]);
    source.setTitle("Survey");
    const field = source.getForm().createTextField("person.name");
    field.setText("Ada");
    field.addToPage(page, { x: 20, y: 20, width: 100, height: 20 });
    source.catalog.set(PDFName.of("Outlines"), source.context.register(source.context.obj({ Type: "Outlines", Count: 0 })));

    const doc = await mark(await source.save());
    expect(doc.getTitle()).toBe("Survey");
    expect(doc.getForm().getTextField("person.name").getText()).toBe("Ada");
    expect(doc.catalog.lookup(PDFName.of("Outlines"), PDFDict)).toBeDefined();
  });

  it("reports progress after reading and after saving", async () => {
    const steps: number[][] = [];
    const onProgress = (...step: number[]) => steps.push(step);
    await watermarkPdf(await makeNumberedPdf(100, 1), PNG, settings(), { onProgress });
    expect(steps).toEqual([[1, 2], [2, 2]]);
  });

  it.each<[string, Partial<WatermarkSettings>]>([
    ["no pages", { pages: [] }],
    ["a page past the end", { pages: [2] }],
    ["a negative page", { pages: [-1] }],
    ["an opacity of 0", { opacity: 0 }],
    ["a size over 1", { placement: { scale: 3, angle: 0, position: { kind: "repeat" } } }],
  ])("refuses %s", async (_, changes) => {
    await expectError(watermarkPdf(await makeNumberedPdf(100, 2), PNG, settings(changes)), "range");
  });

  it("refuses a picture that is not a PNG", async () => {
    await expectError(watermarkPdf(await makeNumberedPdf(100, 1), notAPdf(), settings()), "image");
  });

  it("refuses encrypted, corrupted and non-PDF files", async () => {
    await expectError(watermarkPdf(await makeEncryptedPdf(), PNG, settings()), "encrypted");
    await expectError(watermarkPdf(corruptPdf(), PNG, settings()), "invalid");
    await expectError(watermarkPdf(notAPdf(), PNG, settings()), "invalid");
  });
});
