import { unzipSync } from "fflate";
import { PDFDict, PDFDocument, PDFName, PDFRawStream, decodePDFRawStream } from "pdf-lib";
import { describe, expect, it, vi } from "vitest";
import { ImagesToPdfError, imagesToPdf, type ImagesToPdfOptions, type Redraw, type RedrawJob, type SourceImage } from "./images-to-pdf";
import type { Layout } from "./images-to-pdf-plan";
import { exifSegment, fakeJpeg, makePng, withSegments } from "./test-fixtures";

const FIT: Layout = { size: "fit", orientation: "auto", margin: "none", perPage: 1 };
const options = (more: Partial<ImagesToPdfOptions> = {}): ImagesToPdfOptions => ({ layout: FIT, small: false, names: null, maxPixels: 1e8, ...more });
const image = (file: Uint8Array, width: number, height: number, more: Partial<SourceImage> = {}): SourceImage => ({ file, width, height, rotation: 0, crop: null, ...more });
const photo = (width = 400, height = 300, size = 200) => image(fakeJpeg({ width, height, size }), width, height);

/** Stands in for the browser: makes a picture of the right size. */
const redraw = () =>
  vi.fn<Redraw>(async ({ width, height, format }: RedrawJob) => (format === "png" ? makePng({ width, height }) : fakeJpeg({ width, height, size: 50 })));
const never: Redraw = async () => {
  throw new Error("not expected");
};

const joined = (pieces: readonly Uint8Array[]) => new Uint8Array(Buffer.concat(pieces));

async function pagesOf(bytes: Uint8Array) {
  const doc = await PDFDocument.load(bytes);
  return doc.getPages().map((page) => {
    const pictures = page.node.Resources()!.lookup(PDFName.of("XObject"), PDFDict);
    const images = pictures.keys().map((key) => pictures.lookup(key) as PDFRawStream);
    const contents = page.node.Contents() as unknown as { asArray?: () => unknown[] };
    const parts = contents.asArray ? contents.asArray().map((ref) => doc.context.lookup(ref as never)) : [contents];
    const drawing = parts.map((part) => Buffer.from(decodePDFRawStream(part as PDFRawStream).decode()).toString()).join("\n");
    const matrices = [...drawing.matchAll(/^(.*) cm$/gm)].map((match) => match[1].split(" ").map((n) => Math.round(Number(n))));
    return { size: page.getSize(), images, matrices };
  });
}

const entry = (stream: PDFRawStream, key: string) => String(stream.dict.lookup(PDFName.of(key)));

describe("imagesToPdf", () => {
  it("puts JPG data in the PDF as it is, without hidden details or extra pictures", async () => {
    const plain = fakeJpeg({ width: 400, height: 300, size: 200 });
    const tagged = Buffer.concat([withSegments(plain, exifSegment(1)), Buffer.from("SECRET-PREVIEW")]);
    const { pieces, pageCount } = await imagesToPdf([image(tagged, 400, 300)], options(), never);
    expect(pageCount).toBe(1);
    const [{ images, size }] = await pagesOf(joined(pieces));
    expect(images[0].contents).toEqual(plain);
    expect(entry(images[0], "ColorSpace")).toBe("/DeviceRGB");
    expect(size.width).toBeCloseTo(841.89, 1);
    expect(Buffer.from(joined(pieces)).includes("SECRET")).toBe(false);
  });

  // The picture's left bottom corner is the origin; a, b is its bottom edge and c, d its left edge.
  it.each([
    [1, [842, 0, 0, 631, 0, 0]],
    [2, [-842, 0, 0, 631, 842, 0]],
    [3, [-842, 0, 0, -631, 842, 631]],
    [4, [842, 0, 0, -631, 0, 631]],
    [5, [0, -631, -842, 0, 842, 631]],
    [6, [0, -631, 842, 0, 0, 631]],
    [7, [0, 631, 842, 0, 0, 0]],
    [8, [0, 631, -842, 0, 842, 0]],
  ])("turns a photo with orientation %i upright", async (orientation, matrix) => {
    const [width, height] = orientation >= 5 ? [300, 400] : [400, 300];
    const file = withSegments(fakeJpeg({ width, height }), exifSegment(orientation));
    const { pieces } = await imagesToPdf([image(file, 400, 300)], options(), never);
    const [{ matrices }] = await pagesOf(joined(pieces));
    expect(matrices.at(-1)!.map((n) => n + 0)).toEqual(matrix);
  });

  it("turns an image as the visitor asked", async () => {
    const { pieces } = await imagesToPdf([{ ...photo(), rotation: 90 }], options(), never);
    const [{ matrices, size }] = await pagesOf(joined(pieces));
    expect(size.height).toBeGreaterThan(size.width);
    expect(matrices.at(-1)!.map((n) => n + 0)).toEqual([0, -842, 631, 0, 0, 842]);
  });

  it("keeps the colour profile of a photo", async () => {
    const profile = new Uint8Array(60);
    profile.set(Buffer.from("RGB "), 16);
    profile.set(Buffer.from("acsp"), 36);
    const segment = [0xff, 0xe2, 0, 76, ...Buffer.from("ICC_PROFILE\0"), 1, 1, ...profile];
    const file = withSegments(fakeJpeg({ width: 400, height: 300 }), segment);
    const { pieces } = await imagesToPdf([image(file, 400, 300)], options(), never);
    const [{ images }] = await pagesOf(joined(pieces));
    expect(entry(images[0], "ColorSpace")).toContain("ICCBased");
  });

  it.each([
    ["colour", 2, "/DeviceRGB"],
    ["grey", 0, "/DeviceGray"],
    ["palette", 3, "Indexed"],
    ["see-through", 6, "/DeviceRGB"],
  ] as const)("adds a %s PNG without drawing it", async (_, kind, colors) => {
    const { pieces } = await imagesToPdf([image(makePng({ width: 4, height: 3, kind }), 4, 3)], options(), never);
    const [{ images }] = await pagesOf(joined(pieces));
    const picture = images.find((one) => entry(one, "ColorSpace").includes(colors))!;
    expect(entry(picture, "Width")).toBe("4");
    expect(entry(picture, "Filter")).toBe("/FlateDecode");
  });

  it("draws images that a PDF can't show as they are", async () => {
    const draw = redraw();
    const lying = withSegments(fakeJpeg({ width: 400, height: 300 }), exifSegment(6)); // but seen as 400 x 300
    const { pieces } = await imagesToPdf(
      [
        image(Uint8Array.from(Buffer.from("GIF89a")), 40, 30),
        image(fakeJpeg({ width: 400, height: 300, channels: 4 }), 400, 300),
        image(lying, 400, 300),
        image(makePng({ width: 4, height: 3, chunks: [["eXIf", [1]]] }), 4, 3),
      ],
      options(),
      draw,
    );
    expect(await pagesOf(joined(pieces))).toHaveLength(4);
    expect(draw.mock.calls.map(([{ format, width }]) => [format, width])).toEqual([["png", 40], ["jpeg", 400], ["jpeg", 400], ["png", 4]]);
  });

  it("always draws a cropped image again, so the rest is not in the PDF", async () => {
    const draw = redraw();
    const crop = { left: 0.5, top: 0, right: 1, bottom: 0.5 };
    const cropped = { ...photo(), crop };
    const { pieces } = await imagesToPdf([cropped], options(), draw);
    expect(draw).toHaveBeenCalledWith(expect.objectContaining({ crop, width: 200, height: 150, format: "jpeg" }));
    const [{ images }] = await pagesOf(joined(pieces));
    expect(images).toHaveLength(1);
    expect(images[0].contents).not.toEqual(cropped.file);
    // Also when the browser can't draw it: better no PDF than one with the hidden part.
    await expect(imagesToPdf([cropped], options(), async () => null)).rejects.toMatchObject({ reason: "invalid", imageIndex: 0 });
    await expect(imagesToPdf([cropped], options({ small: true }), async () => null)).rejects.toMatchObject({ reason: "invalid" });
  });

  it("makes large photos smaller, unless that does not help", async () => {
    const draw = redraw();
    const { pieces } = await imagesToPdf([photo(4000, 3000, 5000), photo(400, 300, 5)], options({ small: true }), draw);
    // 150 dots per inch on a page as long as A4.
    expect(draw.mock.calls.map(([{ width }]) => width)).toEqual([1754, 400]);
    const [large, tiny] = await pagesOf(joined(pieces));
    expect(entry(large.images[0], "Width")).toBe("1754");
    expect(tiny.images[0].contents).toEqual(photo(400, 300, 5).file);
  });

  it("stays within what the device can draw", async () => {
    const draw = redraw();
    await imagesToPdf([{ ...photo(4000, 3000), crop: { left: 0, top: 0, right: 1, bottom: 0.999 } }], options({ maxPixels: 1e6 }), draw);
    const [{ width, height }] = draw.mock.calls[0];
    expect(width * height).toBeLessThan(1.01e6);
  });

  it("makes a ZIP with one PDF per page", async () => {
    const layout: Layout = { ...FIT, size: "letter", perPage: 2 };
    const { pieces, pageCount } = await imagesToPdf([photo(), photo(), photo()], options({ layout, names: ["one.pdf", "two.pdf"] }), never);
    expect(pageCount).toBe(2);
    const files = unzipSync(joined(pieces));
    expect(Object.keys(files)).toEqual(["one.pdf", "two.pdf"]);
    expect((await pagesOf(files["one.pdf"]))[0].images).toHaveLength(2);
    expect((await pagesOf(files["two.pdf"]))[0].images).toHaveLength(1);
  });

  it("reports progress for each image and for saving", async () => {
    const seen: string[] = [];
    await imagesToPdf([photo(), photo()], options(), never, (done, total) => seen.push(`${done}/${total}`));
    expect(seen).toEqual(["1/3", "2/3", "3/3"]);
  });

  it("says which image can't be used", async () => {
    await expect(imagesToPdf([], options(), never)).rejects.toMatchObject({ reason: "empty" });
    const text = image(Uint8Array.from(Buffer.from("not an image")), 4, 3);
    await expect(imagesToPdf([photo(), text], options(), never)).rejects.toEqual(new ImagesToPdfError("invalid", 1));
    const broken = image(fakeJpeg({ width: 4, height: 3 }).subarray(0, 9), 4, 3);
    await expect(imagesToPdf([broken], options(), async () => null)).rejects.toMatchObject({ reason: "invalid", imageIndex: 0 });
  });
});
