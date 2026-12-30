import { deflateSync } from "node:zlib";
import { PDFDict, PDFDocument, PDFRawStream, PDFString, type PDFObject } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { CompressError, compressPdf } from "./compress";
import type { Reencode, ReencodeRequest } from "./compress-images";
import type { CompressOptions } from "./compress-plan";
import {
  addImage,
  certificatePdf,
  corruptPdf,
  fakeJpeg,
  makeForm,
  makeNumberedPdf,
  name,
  notAPdf,
  pageWidths,
  protectPdf,
  testQpdf,
} from "./test-fixtures";

const LIGHT: CompressOptions = { images: null, targetBytes: null, grayscale: false, removeMetadata: false };
const IMAGES: CompressOptions = { ...LIGHT, images: { dpi: 150, quality: 70 } };

/** Stands in for the browser: a result whose size follows from its pixels and quality. */
function encoder(answer?: (request: ReencodeRequest) => Uint8Array | null) {
  const requests: ReencodeRequest[] = [];
  const reencode: Reencode = async (request) => {
    requests.push(request);
    if (answer) return answer(request);
    const { width, height, quality } = request;
    return fakeJpeg({ width, height, size: Math.round((width * height * quality) / 1000) });
  };
  return { requests, reencode };
}

async function compress(input: Uint8Array, options: CompressOptions, reencode: Reencode = encoder().reencode) {
  const progress: number[] = [];
  const result = await compressPdf(await testQpdf(), input, options, reencode, (fraction) => progress.push(fraction));
  return { ...result, progress };
}

type ImageDict = Record<string, PDFObject | string | number>;

/** One A4 page with one JPEG, which counts as a 300 dpi scan of the page. */
async function scan(dict: ImageDict = {}, { channels = 3, edit }: { channels?: number; edit?: (doc: PDFDocument) => ImageDict } = {}) {
  const doc = await PDFDocument.create();
  doc.addPage([595, 842]);
  const [width, height] = [2480, 3508];
  addImage(doc, 0, fakeJpeg({ width, height, channels, size: 900_000 }), { Width: width, Height: height, ...dict, ...edit?.(doc) });
  return doc.save({ useObjectStreams: false });
}

async function images(bytes: Uint8Array | null) {
  const doc = await PDFDocument.load(bytes!, { updateMetadata: false });
  return doc.context
    .enumerateIndirectObjects()
    .map(([, object]) => object)
    .filter((object): object is PDFRawStream => object instanceof PDFRawStream && object.dict.get(name("Subtype")) === name("Image"));
}

const value = (image: PDFRawStream, key: string) => image.dict.lookup(name(key))?.toString();

describe("compressPdf: light", () => {
  it("repacks the file and keeps pages, their order and size", async () => {
    const source = await PDFDocument.load(await makeNumberedPdf(300, 40));
    const input = await source.save({ useObjectStreams: false });
    const { reencode, requests } = encoder();
    const { bytes, pageCount, progress } = await compress(input, LIGHT, reencode);
    expect(bytes!.length).toBeLessThan(input.length);
    expect(pageCount).toBe(40);
    expect(await pageWidths(bytes!)).toEqual(Array.from({ length: 40 }, (_, i) => 300 + i));
    expect(requests).toEqual([]);
    expect(progress.at(-1)).toBe(1);
  });

  it("returns nothing when the file is already compact", async () => {
    const once = await compress(await makeNumberedPdf(300, 40), { ...LIGHT, removeMetadata: true });
    expect(await compress(once.bytes!, LIGHT)).toMatchObject({ bytes: null, pageCount: 40 });
  });

  it("keeps form fields and links", async () => {
    const input = await makeForm({
      edit: (doc) => {
        const action = doc.context.obj({ S: "URI", URI: PDFString.of("https://example.com/") });
        const link = doc.context.obj({ Type: "Annot", Subtype: "Link", Rect: [0, 0, 50, 50] });
        link.set(name("A"), action);
        doc.getPage(0).node.addAnnot(doc.context.register(link));
      },
    });
    for (const options of [LIGHT, IMAGES]) {
      const { bytes } = await compress(input, options);
      const doc = await PDFDocument.load(bytes!);
      expect(doc.getForm().getTextField("city").getText()).toBe("Dhaka");
      expect(doc.getForm().getFields().length).toBe((await PDFDocument.load(input)).getForm().getFields().length);
      const objects = doc.context.enumerateIndirectObjects().map(([, object]) => object.toString());
      expect(objects.some((text) => text.includes("https://example.com/"))).toBe(true);
    }
  });
});

describe("compressPdf: images", () => {
  it("lowers the resolution to fit the page", async () => {
    const { reencode, requests } = encoder();
    const { bytes, progress } = await compress(await scan(), IMAGES, reencode);
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({ width: 1240, height: 1754, quality: 70, grayscale: false });
    const [image] = await images(bytes);
    expect([value(image, "Width"), value(image, "Height"), value(image, "ColorSpace")]).toEqual(["1240", "1754", "/DeviceRGB"]);
    expect(progress).toEqual([...progress].sort((a, b) => a - b));
  });

  it("turns uncompressed images into JPEGs first", async () => {
    const doc = await PDFDocument.create();
    doc.addPage([595, 842]);
    const pixels = Uint8Array.from({ length: 600 * 400 * 3 }, (_, i) => 128 + 60 * Math.sin(i / 700) + 8 * Math.sin(i * i));
    addImage(doc, 0, deflateSync(pixels), { Width: 600, Height: 400, Filter: "FlateDecode" });
    const { reencode, requests } = encoder(() => null);
    const { bytes } = await compress(await doc.save(), IMAGES, reencode);
    expect(requests).toHaveLength(1);
    expect(value((await images(bytes))[0], "Filter")).toBe("/DCTDecode");
  });

  it("keeps the original when the new image is larger or can't be made", async () => {
    for (const answer of [() => null, () => fakeJpeg({ width: 9, height: 9, size: 2_000_000 })]) {
      expect((await compress(await scan(), IMAGES, encoder(answer).reencode)).bytes).toBeNull();
    }
  });

  it("is never larger than Light", async () => {
    const source = await PDFDocument.load(await scan());
    for (let page = 0; page < 40; page++) source.addPage([300, 300]).drawText("text ".repeat(200), { size: 4 });
    const input = await source.save({ useObjectStreams: false });
    const keep = encoder(() => null).reencode;
    const light = await compress(input, { ...LIGHT, removeMetadata: true });
    const strong = await compress(input, { ...IMAGES, removeMetadata: true }, keep);
    expect(strong.bytes!.length).toBeLessThanOrEqual(light.bytes!.length);
  });

  it("still converts the other images when one JPEG is broken", async () => {
    const doc = await PDFDocument.load(await scan({ Filter: "DCTDecode" }));
    const pixels = Uint8Array.from({ length: 600 * 400 * 3 }, (_, i) => 128 + 60 * Math.sin(i / 700) + 8 * Math.sin(i * i));
    addImage(doc, 0, deflateSync(pixels), { Width: 600, Height: 400, Filter: "FlateDecode" });
    const wrapped = deflateSync(fakeJpeg({ width: 500, height: 500 }));
    addImage(doc, 0, wrapped, { Width: 500, Height: 500, Filter: doc.context.obj(["FlateDecode", "DCTDecode"]) });
    const { reencode, requests } = encoder();
    await compress(await doc.save(), IMAGES, reencode);
    expect(requests.map((r) => r.width).sort()).toEqual([1240, 600]);
  });

  it("gives a grey image a colour space for the three channels browsers write", async () => {
    const { bytes } = await compress(await scan({ ColorSpace: "DeviceGray" }, { channels: 1 }), IMAGES);
    expect(value((await images(bytes))[0], "ColorSpace")).toBe("/DeviceRGB");
  });

  it("keeps a colour profile with three channels", async () => {
    const profile = (n: number) => (doc: PDFDocument) => ({
      ColorSpace: doc.context.obj(["ICCBased", doc.context.register(doc.context.stream("profile", { N: n }))]),
    });
    const { bytes } = await compress(await scan({}, { edit: profile(3) }), IMAGES);
    expect(value((await images(bytes))[0], "ColorSpace")).toContain("/ICCBased");
    const { reencode, requests } = encoder();
    await compress(await scan({}, { edit: profile(4), channels: 4 }), IMAGES, reencode);
    expect(requests).toEqual([]);
  });

  it.each<[string, Parameters<typeof scan>]>([
    ["CMYK", [{ ColorSpace: "DeviceCMYK" }, { channels: 4 }]],
    ["no colour space", [{ ColorSpace: "Pattern" }]],
    ["channels that do not match", [{ ColorSpace: "DeviceGray" }]],
    ["inverted values", [{}, { edit: (doc) => ({ Decode: doc.context.obj([1, 0, 1, 0, 1, 0]) }) }]],
    ["a hidden colour", [{}, { edit: (doc) => ({ Mask: doc.context.obj([0, 1, 0, 1, 0, 1]) }) }]],
    ["its own colour setting", [{}, { edit: (doc) => ({ DecodeParms: doc.context.obj({ ColorTransform: 0 }) }) }]],
    ["a mask blended with a colour", [{}, { edit: (doc) => ({
      SMask: doc.context.register(doc.context.stream("x", { Matte: [0, 0, 0] })),
    }) }]],
  ])("leaves an image with %s alone", async (_, args) => {
    const { reencode, requests } = encoder();
    await compress(await scan(...args), IMAGES, reencode);
    expect(requests).toEqual([]);
  });

  it("accepts the usual values written out", async () => {
    const { reencode, requests } = encoder();
    const edit = (doc: PDFDocument) => ({ Decode: doc.context.obj([0, 1, 0, 1, 0, 1]), Filter: doc.context.obj(["DCTDecode"]) });
    await compress(await scan({}, { edit }), IMAGES, reencode);
    expect(requests).toHaveLength(1);
  });

  it("never changes a mask, which has to stay grey", async () => {
    const { reencode, requests } = encoder();
    const edit = (doc: PDFDocument) => ({
      SMask: doc.context.register(
        doc.context.stream(fakeJpeg({ width: 800, height: 600, channels: 1 }), {
          Subtype: "Image", Width: 800, Height: 600, ColorSpace: "DeviceGray", BitsPerComponent: 8, Filter: "DCTDecode",
        }),
      ),
    });
    await compress(await scan({}, { edit }), IMAGES, reencode);
    expect(requests.map((r) => r.width)).toEqual([1240]);
  });

  it("uses the largest page that shows an image, also inside forms that contain each other", async () => {
    const doc = await PDFDocument.create();
    doc.addPage([300, 400]);
    doc.addPage([600, 1440]);
    const image = addImage(doc, 0, fakeJpeg({ width: 4000, height: 6000, size: 900_000 }), { Width: 4000, Height: 6000 });
    const form = doc.context.stream("", { Type: "XObject", Subtype: "Form", BBox: [0, 0, 1, 1] });
    const ref = doc.context.register(form);
    form.dict.set(name("Resources"), doc.context.obj({ XObject: { A: image, B: ref } }));
    doc.getPage(1).node.setXObject(name("Fm"), ref);
    const { reencode, requests } = encoder();
    await compress(await doc.save(), IMAGES, reencode);
    expect(requests[0].height).toBe(3000); // 1440 points are 20 inches
  });
});

describe("compressPdf: one image on many pages", () => {
  const PAGES = 30;

  /** A watermark: one uncompressed image that every page shows, with a soft mask. */
  async function watermarked() {
    const doc = await PDFDocument.create();
    const pixels = Uint8Array.from({ length: 600 * 400 * 3 }, (_, i) => 128 + 60 * Math.sin(i / 700) + 8 * Math.sin(i * i));
    const mask = doc.context.stream(deflateSync(new Uint8Array(600 * 400).fill(99)), {
      Type: "XObject", Subtype: "Image", Width: 600, Height: 400, ColorSpace: "DeviceGray", BitsPerComponent: 8, Filter: "FlateDecode",
    });
    doc.addPage([595, 842]);
    const image = addImage(doc, 0, deflateSync(pixels), {
      Width: 600, Height: 400, Filter: "FlateDecode", SMask: doc.context.register(mask),
    });
    for (let page = 1; page < PAGES; page++) doc.addPage([595, 842]).node.setXObject(name("Im"), image);
    return doc.save();
  }

  it.each<[string, Partial<CompressOptions>]>([
    ["an image level", {}],
    ["grey images", { images: null, grayscale: true }],
    ["a size limit", { images: null, targetBytes: 20_000 }],
  ])("keeps it as one image with %s", async (_, change) => {
    const input = await watermarked();
    const { reencode, requests } = encoder();
    const { bytes, pageCount, progress } = await compress(input, { ...IMAGES, ...change }, reencode);
    expect(bytes!.length).toBeLessThan(input.length / 2);
    expect(pageCount).toBe(PAGES);
    if (!change.targetBytes) expect(requests).toHaveLength(1);
    const found = await images(bytes);
    expect(found.map((image) => value(image, "ColorSpace")).sort()).toEqual(["/DeviceGray", "/DeviceRGB"]);
    const [photo] = found.filter((image) => image.dict.has(name("SMask")));
    expect(value(photo, "Filter")).toBe("/DCTDecode");
    const doc = await PDFDocument.load(bytes!);
    const refs = doc.getPages().map((page) => page.node.Resources()!.lookup(name("XObject"), PDFDict).values()[0]);
    expect(new Set(refs).size).toBe(1);
    expect(progress).toEqual([...progress].sort((a, b) => a - b));
  });
});

describe("compressPdf: extras", () => {
  it("makes images grey even if they get larger, and also without a lower resolution", async () => {
    const answer = ({ width, height }: ReencodeRequest) => fakeJpeg({ width, height, size: 1_000_000 });
    const { reencode, requests } = encoder(answer);
    const { bytes } = await compress(await scan(), { ...LIGHT, grayscale: true }, reencode);
    expect(requests[0]).toMatchObject({ width: 2480, height: 3508, quality: 90, grayscale: true });
    expect((await images(bytes))[0].contents.length).toBeGreaterThan(1_000_000);
  });

  it.each([LIGHT, IMAGES])("removes the title, author and XMP data", async (options) => {
    const doc = await PDFDocument.load(await scan());
    doc.setTitle("Secret title");
    doc.setAuthor("Secret author");
    doc.catalog.set(name("Metadata"), doc.context.register(doc.context.stream("<x>Secret xmp</x>", { Type: "Metadata", Subtype: "XML" })));
    const input = await doc.save();
    const kept = await PDFDocument.load((await compress(input, IMAGES)).bytes!, { updateMetadata: false });
    expect(kept.getTitle()).toBe("Secret title");

    const { bytes } = await compress(input, { ...options, removeMetadata: true });
    const result = await PDFDocument.load(bytes!, { updateMetadata: false });
    expect([result.getTitle(), result.getAuthor(), result.catalog.get(name("Metadata"))]).toEqual([undefined, undefined, undefined]);
  });
});

describe("compressPdf: size limit", () => {
  const limit = (targetBytes: number, change: Partial<CompressOptions> = {}) => ({ ...LIGHT, targetBytes, ...change });

  it("leaves the images alone when repacking is enough", async () => {
    const { reencode, requests } = encoder();
    await compress(await scan(), limit(2_000_000), reencode);
    expect(requests).toEqual([]);
  });

  it("keeps the best quality that fits, always starting from the original", async () => {
    const { reencode, requests } = encoder();
    const { bytes, progress } = await compress(await scan(), limit(200_000), reencode);
    expect(bytes!.length).toBeLessThanOrEqual(200_000);
    // 150 dpi at 70% is the first step that fits; the one above it does not.
    expect(value((await images(bytes))[0], "Width")).toBe("1240");
    expect(new Set(requests.map((r) => r.jpeg.length)).size).toBe(1);
    expect(progress).toEqual([...progress].sort((a, b) => a - b));
  });

  it("returns the smallest result when nothing fits", async () => {
    const { bytes } = await compress(await scan(), limit(1000));
    expect(bytes!.length).toBeGreaterThan(1000);
    expect(value((await images(bytes))[0], "Height")).toBe("584"); // 50 dpi
  });

  it("works together with grey images and with a file that has none", async () => {
    const { reencode, requests } = encoder();
    await compress(await scan(), limit(200_000, { grayscale: true }), reencode);
    expect(requests.every((r) => r.grayscale)).toBe(true);
    expect((await compress(await makeNumberedPdf(300, 2), limit(10))).pageCount).toBe(2);
  });
});

describe("compressPdf: files it can't use", () => {
  const reason = (input: Uint8Array, options = IMAGES) =>
    compress(input, options).then(
      () => "none",
      (error: unknown) => (error instanceof CompressError ? error.reason : String(error)),
    );

  it("refuses protected files instead of keeping or removing the protection", async () => {
    const plain = await makeNumberedPdf(300, 2);
    expect(await reason(await protectPdf(plain, { password: "tulip" }))).toBe("encrypted");
    expect(await reason(await protectPdf(plain, { password: "" }), LIGHT)).toBe("encrypted");
    expect(await reason(await certificatePdf())).toBe("encrypted");
  });

  it("refuses damaged files and other files", async () => {
    for (const input of [corruptPdf(), notAPdf(), new Uint8Array()]) {
      expect(await reason(input)).toBe("invalid");
      expect(await reason(input, LIGHT)).toBe("invalid");
    }
  });

  it("cleans up, so the next file starts fresh", async () => {
    await reason(corruptPdf());
    const { files } = await testQpdf();
    for (const path of ["/input.pdf", "/images.pdf", "/edited.pdf", "/output.pdf"]) expect(() => files.readFile(path)).toThrow();
  });
});
