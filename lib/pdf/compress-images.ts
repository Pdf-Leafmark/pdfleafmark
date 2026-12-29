// SPDX-License-Identifier: AGPL-3.0-only
/** Finds the JPEG images in a PDF that can safely be saved again, and replaces them. */
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFObjectCopier,
  PDFRawStream,
  PDFRef,
  PDFStream,
  type PDFContext,
  type PDFObject,
} from "pdf-lib";
import { imageSize, type ImageSettings } from "./compress-plan";
import { readJpegHeader, stripJpegProfile, type JpegHeader } from "./jpeg-header";

/** What to turn an image into. */
export interface ReencodeRequest {
  jpeg: Uint8Array;
  width: number;
  height: number;
  quality: number;
  grayscale: boolean;
}

/** Decodes a JPEG and saves it again as a 3-channel JPEG. Null if this browser can't. */
export type Reencode = (request: ReencodeRequest) => Promise<Uint8Array | null>;

interface JpegImage {
  ref: PDFRef;
  original: PDFRawStream;
  header: JpegHeader;
  /** Long side of the largest page that shows it, in points. */
  pageSide: number;
}

/** Decoding takes 4 bytes for each pixel, which phones can't spare. */
const MAX_PIXELS = 50_000_000;

const name = (text: string) => PDFName.of(text);

/** All images that can be saved again. Others stay as they are. */
export function findJpegImages(doc: PDFDocument): JpegImage[] {
  const { context } = doc;
  const { sides, largest } = pageSides(doc);
  const masks = maskRefs(context);
  const images: JpegImage[] = [];
  for (const [ref, object] of context.enumerateIndirectObjects()) {
    // A mask must stay grey, and its values are not colours.
    if (!(object instanceof PDFRawStream) || masks.has(ref)) continue;
    const header = usableJpeg(object, context);
    if (header) images.push({ ref, original: object, header, pageSide: sides.get(ref) ?? largest });
  }
  return images;
}

/** Images that are not plain JPEGs, copied into a PDF of their own under a name for each. */
export interface ImageSheet {
  sheet: PDFDocument;
  sources: { key: PDFName; ref: PDFRef; original: PDFRawStream }[];
}

/**
 * Puts every image that is not a plain JPEG on one page of a new PDF, for qpdf to turn into JPEGs.
 * In the PDF itself, qpdf would make a copy of a shared image for each page that shows it.
 */
export async function makeImageSheet({ context }: PDFDocument): Promise<ImageSheet> {
  const sheet = await PDFDocument.create();
  const page = sheet.addPage();
  const copier = PDFObjectCopier.for(context, sheet.context);
  const masks = maskRefs(context);
  const sources: ImageSheet["sources"] = [];
  for (const [ref, object] of context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFRawStream) || masks.has(ref)) continue;
    if (object.dict.lookup(name("Subtype")) !== name("Image") || onlyEntry(object.dict, "Filter") === name("DCTDecode")) continue;
    const key = name(`Image${sources.length}`);
    page.node.setXObject(key, copier.copy(ref));
    sources.push({ key, ref, original: object });
  }
  return { sheet, sources };
}

/** Takes over the images that became JPEGs. Each stays the same object, so pages still share it. */
export function takeConvertedImages({ context }: PDFDocument, { sources }: ImageSheet, converted: PDFDocument) {
  const objects = converted.getPage(0).node.Resources()?.lookup(name("XObject"));
  if (!(objects instanceof PDFDict)) return;
  for (const { key, ref, original } of sources) {
    const image = objects.lookup(key);
    if (!(image instanceof PDFRawStream) || onlyEntry(image.dict, "Filter") !== name("DCTDecode")) continue;
    const dict = original.dict.clone(context);
    dict.set(name("Filter"), name("DCTDecode"));
    dict.delete(name("DecodeParms"));
    context.assign(ref, PDFRawStream.of(dict, image.contents));
  }
}

/** Saves one image again, or puts the original back if that is not better. */
export async function replaceImage(
  { context }: PDFDocument,
  { ref, original, header, pageSide }: JpegImage,
  { dpi, quality }: ImageSettings,
  grayscale: boolean,
  reencode: Reencode,
): Promise<void> {
  const size = imageSize(header.width, header.height, pageSide, dpi);
  const toGrey = grayscale && header.channels === 3;
  const jpeg = await reencode({ jpeg: stripJpegProfile(original.contents), ...size, quality, grayscale: toGrey });
  if (!jpeg || (!toGrey && jpeg.length >= original.contents.length)) {
    context.assign(ref, original);
    return;
  }
  const dict = original.dict.clone(context);
  dict.set(name("Width"), PDFNumber.of(size.width));
  dict.set(name("Height"), PDFNumber.of(size.height));
  dict.set(name("Filter"), name("DCTDecode"));
  dict.delete(name("DecodeParms"));
  // Browsers always save three channels, so a grey image needs a colour space with three.
  if (header.channels === 1) {
    dict.set(name("ColorSpace"), name("DeviceRGB"));
    dict.delete(name("Decode"));
  }
  context.assign(ref, PDFRawStream.of(dict, jpeg));
}

function usableJpeg({ dict, contents }: PDFRawStream, context: PDFContext): JpegHeader | null {
  if (dict.lookup(name("Subtype")) !== name("Image") || !isPlainJpeg(dict)) return null;
  const channels = colorChannels(dict.lookup(name("ColorSpace")), context);
  const header = channels && readJpegHeader(contents);
  if (!header || header.channels !== channels || header.width * header.height > MAX_PIXELS) return null;
  if (!isDefaultDecode(dict.lookup(name("Decode")))) return null;
  // An array lists colours to hide, which would no longer match exactly.
  if (dict.lookup(name("Mask")) instanceof PDFArray) return null;
  const softMask = dict.lookup(name("SMask"));
  if (softMask instanceof PDFStream && softMask.dict.has(name("Matte"))) return null;
  return header;
}

/** An entry that may be written as a list of one. */
function onlyEntry(dict: PDFDict, key: string): PDFObject | undefined {
  const value = dict.lookup(name(key));
  return value instanceof PDFArray && value.size() === 1 ? value.lookup(0) : value;
}

/** True if JPEG is the only filter and it has no colour setting of its own. */
function isPlainJpeg(dict: PDFDict): boolean {
  const settings = onlyEntry(dict, "DecodeParms");
  return onlyEntry(dict, "Filter") === name("DCTDecode") && !(settings instanceof PDFDict && settings.has(name("ColorTransform")));
}

function isDefaultDecode(decode: PDFObject | undefined): boolean {
  if (!(decode instanceof PDFArray)) return true;
  return decode.asArray().every((value, i) => value instanceof PDFNumber && value.asNumber() === i % 2);
}

/** 1 for grey, 3 for RGB, null for anything else (CMYK, Lab, spot colours). */
function colorChannels(space: PDFObject | undefined, context: PDFContext): 1 | 3 | null {
  if (space instanceof PDFArray && space.size() > 1 && space.lookup(0) === name("ICCBased")) {
    const profile = context.lookup(space.get(1));
    const count = profile instanceof PDFStream ? profile.dict.lookup(name("N")) : undefined;
    const channels = count instanceof PDFNumber ? count.asNumber() : 0;
    return channels === 1 || channels === 3 ? channels : null;
  }
  const kind = space instanceof PDFArray && space.size() > 0 ? space.lookup(0) : space;
  if (kind === name("DeviceGray") || kind === name("CalGray")) return 1;
  return kind === name("DeviceRGB") || kind === name("CalRGB") ? 3 : null;
}

/** Everything that is used as a mask of an image. */
function maskRefs(context: PDFContext): Set<PDFRef> {
  const refs = new Set<PDFRef>();
  for (const [, object] of context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFStream)) continue;
    for (const key of ["SMask", "Mask"]) {
      const mask = object.dict.get(name(key));
      if (mask instanceof PDFRef) refs.add(mask);
    }
  }
  return refs;
}

/** For every image and form on a page: the long side of the largest page that shows it. */
function pageSides(doc: PDFDocument): { sides: Map<PDFRef, number>; largest: number } {
  const sides = new Map<PDFRef, number>();
  let largest = 0;
  for (const page of doc.getPages()) {
    const { width, height } = page.getMediaBox();
    const unit = page.node.lookup(name("UserUnit"));
    const side = Math.max(Math.abs(width), Math.abs(height)) * (unit instanceof PDFNumber ? unit.asNumber() : 1);
    largest = Math.max(largest, side);
    // Forms can hold more images and forms. Each is visited again only for a larger page, so
    // forms that contain each other still come to an end.
    const pending = [page.node.Resources()];
    for (let resources = pending.pop(); resources; resources = pending.pop()) {
      const objects = resources.lookup(name("XObject"));
      if (!(objects instanceof PDFDict)) continue;
      for (const value of objects.values()) {
        if (!(value instanceof PDFRef) || (sides.get(value) ?? 0) >= side) continue;
        sides.set(value, side);
        const object = doc.context.lookup(value);
        const inner = object instanceof PDFStream ? object.dict.lookup(name("Resources")) : undefined;
        if (inner instanceof PDFDict) pending.push(inner);
      }
    }
  }
  return { sides, largest };
}
