import { PDFDict, PDFDocument, PDFHexString, PDFName, PDFNumber, PDFString } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { RotateError, rotatePdf } from "./rotate";
import type { Rotation } from "./rotation";
import { corruptPdf, makeEncryptedPdf, makeNumberedPdf, makePdf, notAPdf, pageWidths } from "./test-fixtures";

const angles = async (bytes: Uint8Array) =>
  (await PDFDocument.load(bytes)).getPages().map((page) => page.getRotation().angle);

async function expectRotateError(promise: Promise<unknown>, reason: string) {
  const error = await promise.catch((e: unknown) => e);
  expect(error).toBeInstanceOf(RotateError);
  expect((error as RotateError).reason).toBe(reason);
}

describe("rotatePdf", () => {
  it("turns only the chosen pages and keeps order and sizes", async () => {
    const result = await rotatePdf(await makeNumberedPdf(100, 4), [90, 0, 180, 270]);
    expect(result.pageCount).toBe(4);
    expect(await angles(result.bytes)).toEqual([90, 0, 180, 270]);
    expect(await pageWidths(result.bytes)).toEqual([100, 101, 102, 103]);
  });

  it("adds to a page's own rotation and wraps around", async () => {
    const source = await makePdf([{ width: 200, rotate: 90 }, { width: 300, rotate: 270 }, { width: 400, rotate: 180 }]);
    expect(await angles((await rotatePdf(source, [90, 90, 0])).bytes)).toEqual([180, 0, 180]);
  });

  it("adds to a rotation inherited from the page tree, without turning other pages", async () => {
    const doc = await PDFDocument.create();
    doc.addPage([200, 300]);
    doc.addPage([200, 300]);
    doc.catalog.Pages().set(PDFName.of("Rotate"), PDFNumber.of(90));
    const source = await doc.save();
    expect(await angles(source)).toEqual([90, 90]);
    expect(await angles((await rotatePdf(source, [90, 0])).bytes)).toEqual([180, 90]);
  });

  it("keeps bookmarks, filled form fields and document details", async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([300, 400]);
    doc.addPage([300, 400]);
    doc.setTitle("Survey");
    doc.setProducer("Fixture");
    const field = doc.getForm().createTextField("person.name");
    field.setText("Ada");
    field.addToPage(page, { x: 20, y: 20, width: 100, height: 20 });
    const { context } = doc;
    const outlines = context.nextRef();
    const item = context.register(
      context.obj({ Title: PDFHexString.fromText("Chapter 1"), Parent: outlines, Dest: [page.ref, "Fit"] }),
    );
    context.assign(outlines, context.obj({ Type: "Outlines", First: item, Last: item, Count: 1 }));
    doc.catalog.set(PDFName.of("Outlines"), outlines);

    const { bytes } = await rotatePdf(await doc.save(), [90, 0]);

    const out = await PDFDocument.load(bytes, { updateMetadata: false });
    expect(out.getPages().map((p) => p.getRotation().angle)).toEqual([90, 0]);
    expect(out.getTitle()).toBe("Survey");
    expect(out.getProducer()).toBe("Fixture");
    expect(out.getForm().getTextField("person.name").getText()).toBe("Ada");
    const bookmark = out.catalog.lookup(PDFName.of("Outlines"), PDFDict).lookup(PDFName.of("First"), PDFDict);
    expect(bookmark.lookup(PDFName.of("Title"), PDFString, PDFHexString).decodeText()).toBe("Chapter 1");
    // The bookmark still points at the page that was turned.
    expect(bookmark.lookup(PDFName.of("Dest"))?.toString()).toContain(out.getPage(0).ref.toString());
  });

  it("reports progress after reading and after saving", async () => {
    const steps: number[][] = [];
    await rotatePdf(await makeNumberedPdf(100, 1), [90], { onProgress: (...step) => steps.push(step) });
    expect(steps).toEqual([[1, 2], [2, 2]]);
  });

  it.each([
    ["too few rotations", [90]],
    ["too many rotations", [90, 0, 0]],
    ["an odd angle", [45 as Rotation, 0]],
  ] as [string, Rotation[]][])("refuses %s", async (_, rotations) => {
    await expectRotateError(rotatePdf(await makeNumberedPdf(100, 2), rotations), "range");
  });

  it("refuses encrypted, corrupted and non-PDF files", async () => {
    await expectRotateError(rotatePdf(await makeEncryptedPdf(), [90]), "encrypted");
    await expectRotateError(rotatePdf(corruptPdf(), [90]), "invalid");
    await expectRotateError(rotatePdf(notAPdf(), [90]), "invalid");
  });
});
