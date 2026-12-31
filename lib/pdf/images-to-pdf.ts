// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Makes a PDF from images. Pure TypeScript on top of pdf-lib: no DOM or React, so it runs in a Web
 * Worker in the browser and in Node for unit tests. Drawing pixels needs a browser, so it is passed in.
 *
 * JPG and most PNG pictures are put in the PDF as they are, without compressing them again. Hidden
 * details (place, camera, comments) are never copied. Cropped images are always drawn again, so the
 * parts that were cut off are not in the PDF.
 */
import {
  PDFDocument,
  PDFHexString,
  PDFName,
  concatTransformationMatrix,
  drawObject,
  popGraphicsState,
  pushGraphicsState,
  type PDFRef,
} from "pdf-lib";
import { imageType, isLossless, type ImageType } from "./image-type";
import { finalSize, planPages, turnPoint, type Crop, type ImageShape, type Layout, type PlacedImage } from "./images-to-pdf-plan";
import { readJpegPhoto, type ExifOrientation, type JpegPhoto } from "./jpeg-header";
import type { Point, Size } from "./page-geometry";
import { readPng, type PngData } from "./png-data";
import { zipInSteps } from "./zip";

export type ImagesToPdfFailure =
  /** No images. */
  | "empty"
  /** An image can't be read. */
  | "invalid";

export class ImagesToPdfError extends Error {
  constructor(
    readonly reason: ImagesToPdfFailure,
    /** Position of the image that caused the error. */
    readonly imageIndex?: number,
  ) {
    super(`Images to PDF failed: ${reason}`);
    this.name = "ImagesToPdfError";
  }
}

export interface SourceImage extends ImageShape {
  file: Uint8Array;
}

export interface ImagesToPdfOptions {
  layout: Layout;
  /** Makes large photos smaller. */
  small: boolean;
  /** One name per page to get a ZIP with a PDF for each, or null for a single PDF. */
  names: readonly string[] | null;
  /** Most pixels this device can draw at once. */
  maxPixels: number;
}

export interface RedrawJob {
  file: Uint8Array;
  type: ImageType;
  crop: Crop | null;
  /** Size of the new picture in pixels. */
  width: number;
  height: number;
  format: "jpeg" | "png";
  /** 1-100, for JPEG. */
  quality: number;
}

/** Draws an image upright on white. Null if that is not possible. */
export type Redraw = (job: RedrawJob) => Promise<Uint8Array | null>;

const SMALL = { dpi: 150, quality: 75 };
const ORIGINAL_QUALITY = 92;
/** Firefox can't draw longer sides. */
const MAX_SIDE = 32_000;

/** A picture that can go into a PDF as it is. */
type Picture = { kind: "jpeg"; photo: JpegPhoto } | { kind: "png"; png: PngData; file: Uint8Array };

export interface ImagesToPdfResult {
  /** The PDF or ZIP, in pieces that belong together. */
  pieces: Uint8Array[];
  pageCount: number;
}

export async function imagesToPdf(
  images: readonly SourceImage[],
  { layout, names, ...how }: ImagesToPdfOptions,
  redraw: Redraw,
  onProgress?: (done: number, total: number) => void,
): Promise<ImagesToPdfResult> {
  if (images.length === 0) throw new ImagesToPdfError("empty");
  const pages = planPages(images, layout);
  const total = images.length + 1;
  const pieces: Uint8Array[] = [];
  const zip = names && zipInSteps((piece) => pieces.push(piece));
  let doc = await PDFDocument.create();
  let done = 0;

  for (const [number, { width, height, images: placed }] of pages.entries()) {
    const page = doc.addPage([width, height]);
    for (const place of placed) {
      const image = images[place.index];
      const { ref, orientation } = await addPicture(doc, image, place, how, redraw);
      const key = page.node.newXObject("Image", ref);
      page.pushOperators(
        pushGraphicsState(),
        concatTransformationMatrix(...placement(place, height, orientation, image)),
        drawObject(key),
        popGraphicsState(),
      );
      done += 1;
      onProgress?.(done, total);
    }
    if (zip) {
      zip.add({ name: names[number], bytes: await doc.save() });
      doc = await PDFDocument.create();
    }
  }
  if (zip) zip.finish();
  else pieces.push(await doc.save());
  onProgress?.(total, total);
  return { pieces, pageCount: pages.length };
}

async function addPicture(
  doc: PDFDocument,
  image: SourceImage,
  place: PlacedImage,
  { small, maxPixels }: Pick<ImagesToPdfOptions, "small" | "maxPixels">,
  redraw: Redraw,
): Promise<{ ref: PDFRef; orientation: ExifOrientation }> {
  const { file } = image;
  const type = imageType(file);
  if (!type) throw new ImagesToPdfError("invalid", place.index);
  // Its hidden parts would stay in the PDF, so a cropped image can't be used as it is.
  const original = image.crop ? null : usableAsIs(file, image);

  const draw = async (scale: number, format: RedrawJob["format"], quality: number) => {
    const kept = finalSize({ ...image, rotation: 0 });
    const limit = Math.min(Math.sqrt(maxPixels / (kept.width * kept.height)), MAX_SIDE / Math.max(kept.width, kept.height));
    const pixels = (side: number) => Math.max(1, Math.round(side * Math.min(scale, limit)));
    const job = { file, type, crop: image.crop, width: pixels(kept.width), height: pixels(kept.height), format, quality };
    const bytes = await redraw(job);
    const picture = bytes && readPicture(bytes);
    return picture && { picture, size: bytes.length };
  };

  if (small) {
    const scale = Math.min(1, ((place.width / 72) * SMALL.dpi) / finalSize(image).width);
    const drawn = await draw(scale, "jpeg", SMALL.quality);
    if (drawn && (!original || drawn.size < file.length)) return embed(doc, drawn.picture);
  }
  if (original) {
    try {
      return await embed(doc, original);
    } catch {
      // Something in it is unusual. The browser may still be able to read it.
    }
  }
  const drawn = await draw(1, isLossless(file) ? "png" : "jpeg", ORIGINAL_QUALITY);
  if (!drawn) throw new ImagesToPdfError("invalid", place.index);
  return embed(doc, drawn.picture);
}

function readPicture(file: Uint8Array): Picture | null {
  const photo = readJpegPhoto(file);
  if (photo) return { kind: "jpeg", photo };
  const png = readPng(file);
  return png && { kind: "png", png, file };
}

/** Null if the image has to be drawn again to look the same in a PDF as in the browser. */
function usableAsIs(file: Uint8Array, seen: Size): Picture | null {
  const picture = readPicture(file);
  if (!picture) return null;
  if (picture.kind === "png") {
    const { width, height, turned } = picture.png;
    return !turned && width === seen.width && height === seen.height ? picture : null;
  }
  const { bits, channels, orientation, width, height } = picture.photo;
  // Orientations from 5 on lie on their side. The size also tells whether the browser agrees.
  const [w, h] = orientation >= 5 ? [height, width] : [width, height];
  return bits === 8 && (channels === 1 || channels === 3) && w === seen.width && h === seen.height ? picture : null;
}

async function embed(doc: PDFDocument, picture: Picture): Promise<{ ref: PDFRef; orientation: ExifOrientation }> {
  const { context } = doc;
  if (picture.kind === "jpeg") {
    const { width, height, channels, orientation, profile, data } = picture.photo;
    const device = PDFName.of(channels === 1 ? "DeviceGray" : "DeviceRGB");
    const colors = profile
      ? context.obj([PDFName.of("ICCBased"), context.register(context.flateStream(profile, { N: channels, Alternate: device }))])
      : device;
    const stream = context.stream(data, {
      Type: "XObject", Subtype: "Image", Width: width, Height: height, BitsPerComponent: 8, ColorSpace: colors, Filter: "DCTDecode",
    });
    return { ref: context.register(stream), orientation };
  }

  const { png, file } = picture;
  if (!png.direct) {
    const image = await doc.embedPng(file);
    await image.embed();
    return { ref: image.ref, orientation: 1 };
  }
  const { data, bits, channels, palette } = png.direct;
  const colors = palette
    ? context.obj([PDFName.of("Indexed"), PDFName.of("DeviceRGB"), Math.floor(palette.length / 3) - 1, PDFHexString.of(hex(palette))])
    : PDFName.of(channels === 1 ? "DeviceGray" : "DeviceRGB");
  const stream = context.stream(data, {
    Type: "XObject", Subtype: "Image", Width: png.width, Height: png.height, BitsPerComponent: bits, ColorSpace: colors,
    Filter: "FlateDecode",
    // 15 stands for the filters that PNG uses on each row.
    DecodeParms: { Predictor: 15, Colors: channels, BitsPerComponent: bits, Columns: png.width },
  });
  return { ref: context.register(stream), orientation: 1 };
}

const hex = (bytes: Uint8Array) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");

/** Where a point of the raw picture is once the picture is upright. Fractions, from the top-left corner. */
const UPRIGHT: Record<ExifOrientation, (point: Point) => Point> = {
  1: (point) => point,
  2: ({ x, y }) => ({ x: 1 - x, y }),
  3: ({ x, y }) => ({ x: 1 - x, y: 1 - y }),
  4: ({ x, y }) => ({ x, y: 1 - y }),
  5: ({ x, y }) => ({ x: y, y: x }),
  6: ({ x, y }) => ({ x: 1 - y, y: x }),
  7: ({ x, y }) => ({ x: 1 - y, y: 1 - x }),
  8: ({ x, y }) => ({ x: y, y: 1 - x }),
};

/** The matrix that puts a picture in its place, turned. PDF draws pictures in a square from 0 to 1, with y going up. */
function placement(
  place: PlacedImage,
  pageHeight: number,
  orientation: ExifOrientation,
  { rotation }: ImageShape,
): [number, number, number, number, number, number] {
  const toPage = (x: number, y: number) => {
    const point = turnPoint(UPRIGHT[orientation]({ x, y: 1 - y }), rotation);
    return { x: place.x + point.x * place.width, y: pageHeight - place.y - point.y * place.height };
  };
  const origin = toPage(0, 0);
  const right = toPage(1, 0);
  const up = toPage(0, 1);
  return [right.x - origin.x, right.y - origin.y, up.x - origin.x, up.y - origin.y, origin.x, origin.y];
}
