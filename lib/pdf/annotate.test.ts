import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNumber, PDFRawStream, decodePDFRawStream, type PDFObject } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { AnnotateError, annotatePdf } from "./annotate";
import { MAX_ANNOTATIONS, type Annotation, type PageAnnotations } from "./annotations";
import { corruptPdf, makeEncryptedPdf, makeNumberedPdf, makePdf, notAPdf } from "./test-fixtures";

/** A 2x1 pixel PNG with a transparent pixel. */
const PNG = Uint8Array.from(
  Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAEUlEQVR4nGOQ9bvxX9bvBgMAECwDhszkBKwAAAAASUVORK5CYII=", "base64"),
);

const RED = "#ff0000";
const BOX = { x: 10, y: 20, width: 100, height: 40 };
const RECTANGLE: Annotation = { kind: "rectangle", ...BOX, color: RED, thickness: 2 };
const NOTE: Annotation = { kind: "note", x: 50, y: 60, card: { x: 150, y: 200 }, text: "Which গার্ডেন?", opacity: 0.4 };

const onPage = (annotations: readonly Annotation[], changes: Partial<PageAnnotations> = {}): PageAnnotations[] => [
  { index: 0, width: 400, annotations, ...changes },
];

async function annotate(source: Uint8Array, pages: PageAnnotations[]) {
  const { bytes } = await annotatePdf(source, [PNG], pages);
  return PDFDocument.load(bytes, { updateMetadata: false });
}

const sheet = (rotate?: 0 | 90 | 180 | 270) => makePdf([{ width: 400, height: 600, rotate }]);

const get = (dict: PDFDict, key: string) => dict.lookup(PDFName.of(key));
const numbers = (value: PDFObject | undefined): number[] =>
  (value as PDFArray).asArray().map((n) => Math.round((n as PDFNumber).asNumber() * 100) / 100 + 0);

function annotationsOf(doc: PDFDocument, index = 0): PDFDict[] {
  const list = doc.getPage(index).node.Annots();
  return list ? list.asArray().map((_, i) => list.lookup(i, PDFDict)) : [];
}

const subtypes = (doc: PDFDocument, index = 0) => annotationsOf(doc, index).map((a) => get(a, "Subtype")!.toString());

/** The operators that draw an annotation. */
function drawing(annotation: PDFDict): string {
  const form = (get(annotation, "AP") as PDFDict).lookup(PDFName.of("N")) as PDFRawStream;
  return Buffer.from(decodePDFRawStream(form).decode()).toString("latin1");
}

function look(annotation: PDFDict): PDFDict {
  const form = (get(annotation, "AP") as PDFDict).lookup(PDFName.of("N")) as PDFRawStream;
  const states = form.dict.lookup(PDFName.of("Resources"), PDFDict).lookup(PDFName.of("ExtGState"), PDFDict);
  return states.lookup(PDFName.of("Look"), PDFDict);
}

async function expectError(promise: Promise<unknown>, reason: string) {
  const error = await promise.catch((e: unknown) => e);
  expect(error).toBeInstanceOf(AnnotateError);
  expect((error as AnnotateError).reason).toBe(reason);
}

describe("annotatePdf", () => {
  it("writes every kind as its standard PDF annotation, each with its own drawing", async () => {
    const line = { from: { x: 10, y: 10 }, to: { x: 90, y: 50 }, color: RED, thickness: 2 };
    const markup = { rects: [BOX], color: RED };
    const doc = await annotate(
      await sheet(),
      onPage([
        { kind: "highlight", ...markup },
        { kind: "underline", ...markup },
        { kind: "strikethrough", ...markup },
        { kind: "pen", points: [{ x: 1, y: 1 }, { x: 5, y: 9 }, { x: 20, y: 3 }], color: RED, thickness: 2 },
        RECTANGLE,
        { ...RECTANGLE, kind: "ellipse" },
        { kind: "line", ...line },
        { kind: "arrow", ...line },
        { kind: "text", ...BOX, text: "Hi", color: RED, size: 12, picture: 0 },
        { kind: "image", ...BOX, picture: 0, opacity: 0.5 },
        { kind: "signature", ...BOX, picture: 0, opacity: 1 },
        NOTE,
      ]),
    );
    expect(subtypes(doc)).toEqual([
      "/Highlight", "/Underline", "/StrikeOut", "/Ink", "/Square", "/Circle", "/Line", "/Line",
      "/FreeText", "/Stamp", "/Stamp", "/Text", "/Popup",
    ]);
    const all = annotationsOf(doc).slice(0, -1);
    for (const annotation of all) {
      expect(drawing(annotation).length).toBeGreaterThan(10);
      expect(get(annotation, "F")!.toString()).toBe("4");
      expect(annotation.has(PDFName.of("T"))).toBe(false); // no author
    }
    expect(new Set(all.map((a) => (get(a, "NM") as PDFHexString).decodeText())).size).toBe(all.length);
  });

  it("puts a shape where it was drawn, measured from the bottom of the page", async () => {
    const [square] = annotationsOf(await annotate(await sheet(), onPage([RECTANGLE])));
    // 100x40 at 10,20 from the top of a 600 pt page, plus half the line's thickness.
    expect(numbers(get(square, "Rect"))).toEqual([9, 539, 111, 581]);
    expect(numbers(get(square, "C"))).toEqual([1, 0, 0]);
    expect(drawing(square)).toContain("10 580 m");
  });

  it.each([
    [90, [19, 9, 61, 111]],
    [180, [289, 19, 391, 61]],
    [270, [339, 489, 381, 591]],
  ] as const)("follows a page turned by %i", async (rotate, rect) => {
    const width = rotate === 180 ? 400 : 600;
    const [square] = annotationsOf(await annotate(await sheet(rotate), onPage([RECTANGLE], { width })));
    expect(numbers(get(square, "Rect"))).toEqual(rect);
  });

  it("follows a cropped page and a page shown at another size", async () => {
    const source = await PDFDocument.create();
    source.addPage([500, 700]).setCropBox(50, 100, 400, 500);
    // Placed on a page half as wide, so everything doubles.
    const [square] = annotationsOf(await annotate(await source.save(), onPage([RECTANGLE], { width: 200 })));
    expect(numbers(get(square, "Rect"))).toEqual([68, 478, 272, 562]);
  });

  it("marks each line of text and lets it show through a highlight", async () => {
    const rects = [BOX, { ...BOX, y: 80 }];
    const [highlight] = annotationsOf(await annotate(await sheet(), onPage([{ kind: "highlight", rects, color: "#fde047" }])));
    expect(numbers(get(highlight, "QuadPoints"))).toEqual([
      10, 580, 110, 580, 10, 540, 110, 540,
      10, 520, 110, 520, 10, 480, 110, 480,
    ]);
    expect(get(look(highlight), "BM")!.toString()).toBe("/Multiply");
  });

  it("keeps a note's icon and card apart, linked to each other", async () => {
    const [icon, card] = annotationsOf(await annotate(await sheet(), onPage([NOTE])));
    expect(numbers(get(icon, "Rect"))).toEqual([49, 515, 75, 541]);
    expect(numbers(get(card, "Rect"))).toEqual([150, 280, 350, 400]);
    expect(get(icon, "Popup")).toBe(card);
    expect(get(card, "Parent")).toBe(icon);
    expect((get(icon, "Contents") as PDFHexString).decodeText()).toBe("Which গার্ডেন?");
    expect(get(icon, "CA")!.toString()).toBe("0.4");
    expect(get(look(icon), "ca")!.toString()).toBe("0.4");
  });

  it("writes an image's opacity and keeps text searchable", async () => {
    const [image, text] = annotationsOf(
      await annotate(
        await sheet(),
        onPage([
          { kind: "image", ...BOX, picture: 0, opacity: 0.25 },
          { kind: "text", ...BOX, text: "Line one\nসই", color: RED, size: 12, picture: 0 },
        ]),
      ),
    );
    expect(get(look(image), "ca")!.toString()).toBe("0.25");
    expect(drawing(image)).toContain("100 0 0 40 10 540 cm");
    expect((get(text, "Contents") as PDFHexString).decodeText()).toBe("Line one\nসই");
  });

  it("keeps what is already there, also when pages share one list", async () => {
    const source = await PDFDocument.create();
    const { context } = source;
    const link = context.register(context.obj({ Type: "Annot", Subtype: "Link", Rect: [0, 0, 9, 9] }));
    const shared = context.register(context.obj([link]));
    for (let i = 0; i < 2; i++) source.addPage([400, 600]).node.set(PDFName.of("Annots"), shared);
    source.setTitle("Survey");
    const doc = await annotate(await source.save(), onPage([RECTANGLE]));
    expect(subtypes(doc, 0)).toEqual(["/Link", "/Square"]);
    expect(subtypes(doc, 1)).toEqual(["/Link"]);
    expect(doc.getTitle()).toBe("Survey");
  });

  it("reports progress after reading and after saving", async () => {
    const steps: number[][] = [];
    const onProgress = (...step: number[]) => steps.push(step);
    await annotatePdf(await sheet(), [], onPage([RECTANGLE]), { onProgress });
    expect(steps).toEqual([[1, 2], [2, 2]]);
  });

  it.each<[string, PageAnnotations[]]>([
    ["nothing to add", []],
    ["a page past the end", onPage([RECTANGLE], { index: 1 })],
    ["a missing picture", onPage([{ kind: "image", ...BOX, picture: 1, opacity: 1 }])],
    ["too many annotations", onPage(Array.from({ length: MAX_ANNOTATIONS + 1 }, () => RECTANGLE))],
  ])("refuses %s", async (_, pages) => {
    await expectError(annotatePdf(await makeNumberedPdf(100, 1), [PNG], pages), "range");
  });

  it("refuses a picture that is not a PNG", async () => {
    await expectError(annotatePdf(await sheet(), [notAPdf()], onPage([RECTANGLE])), "image");
  });

  it("refuses encrypted, corrupted and non-PDF files", async () => {
    await expectError(annotatePdf(await makeEncryptedPdf(), [], onPage([RECTANGLE])), "encrypted");
    await expectError(annotatePdf(corruptPdf(), [], onPage([RECTANGLE])), "invalid");
    await expectError(annotatePdf(notAPdf(), [], onPage([RECTANGLE])), "invalid");
  });
});
