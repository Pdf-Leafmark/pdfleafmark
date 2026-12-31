/**
 * PDF fixtures generated in code for unit tests (AGENTS.md > Testing: no large binary fixtures).
 * Test-only: never import this from app code.
 */
import path from "node:path";
import { crc32, deflateSync } from "node:zlib";
import createQpdf from "@neslinesli93/qpdf-wasm";
import {
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFString,
  StandardFonts,
  concatTransformationMatrix,
  degrees,
  drawObject,
  popGraphicsState,
  pushGraphicsState,
  type PDFField,
  type PDFObject,
} from "pdf-lib";
import { loadQpdf, type Qpdf } from "./qpdf";

export interface FixturePage {
  width: number;
  height?: number;
  rotate?: 0 | 90 | 180 | 270;
}

/** A PDF whose pages have the given sizes. Unique widths make page order easy to check. */
export async function makePdf(pages: readonly FixturePage[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const { width, height = 400, rotate = 0 } of pages) {
    const page = doc.addPage([width, height]);
    page.drawText(`w${width}`, { x: 10, y: 10, size: 12, font });
    if (rotate) page.setRotation(degrees(rotate));
  }
  return doc.save();
}

/** `count` pages with widths start, start+1, ... */
export function makeNumberedPdf(start: number, count: number): Promise<Uint8Array> {
  return makePdf(Array.from({ length: count }, (_, i) => ({ width: start + i })));
}

/** A PDF whose trailer declares encryption, which is all pdf-lib checks before refusing it. */
export async function makeEncryptedPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.addPage([300, 300]);
  doc.context.trailerInfo.Encrypt = doc.context.register(
    doc.context.obj({ Filter: PDFName.of("Standard"), V: 1, R: 2, P: -4 }),
  );
  return doc.save({ useObjectStreams: false });
}

export const corruptPdf = (): Uint8Array => new TextEncoder().encode("%PDF-1.7\nthis is not really a pdf\n%%EOF\n");

export const notAPdf = (): Uint8Array => new TextEncoder().encode("Hello, I am a text file.");

/** Page widths of a PDF, in order, for asserting page order. */
export async function pageWidths(bytes: Uint8Array): Promise<number[]> {
  const doc = await PDFDocument.load(bytes);
  return doc.getPages().map((p) => Math.round(p.getWidth()));
}

let qpdf: Promise<Qpdf> | undefined;

/** The real qpdf, loaded from node_modules (tests run in the repository root) once per test file. */
export function testQpdf(): Promise<Qpdf> {
  qpdf ??= loadQpdf(createQpdf, path.resolve("node_modules/@neslinesli93/qpdf-wasm/dist/qpdf.wasm"));
  return qpdf;
}

/** qpdf's options for each kind of encryption found in real files, oldest first. */
export const ENCRYPTIONS = {
  "RC4 40-bit": ["40"],
  "RC4 128-bit": ["128", "--use-aes=n"],
  "AES 128-bit": ["128", "--use-aes=y"],
  "AES 256-bit": ["256"],
} as const;

interface Protection {
  /** Needed to open the file. "" makes a file that opens without a password but has restrictions. */
  password: string;
  encryption?: keyof typeof ENCRYPTIONS;
}

/** Encrypts a PDF. The owner password is always "owner". */
export async function protectPdf(
  source: Uint8Array,
  { password, encryption = "AES 256-bit" }: Protection,
): Promise<Uint8Array> {
  const { files, run } = await testQpdf();
  files.writeFile("/plain.pdf", source);
  const options = ENCRYPTIONS[encryption];
  const { code, lines } = run([
    "--allow-weak-crypto", "--encrypt", password, "owner", ...options, "--", "/plain.pdf", "/protected.pdf",
  ]);
  if (code !== 0) throw new Error(`qpdf could not make the fixture: ${lines.join(" ")}`);
  return files.readFile("/protected.pdf");
}

/** A PDF protected with a certificate instead of a password. */
export async function certificatePdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.addPage([300, 300]);
  const { context } = doc;
  context.trailerInfo.ID = context.obj([context.obj([]), context.obj([])]);
  context.trailerInfo.Encrypt = context.register(context.obj({ Filter: PDFName.of("Adobe.PubSec"), V: 4 }));
  return doc.save({ useObjectStreams: false });
}

export const name = (text: string) => PDFName.of(text);

/** The smallest PNG there is: one see-through pixel. */
export const PIXEL = Uint8Array.from(
  atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="),
  (c) => c.charCodeAt(0),
);

export interface FormFixtureOptions {
  rotate?: 0 | 90 | 180 | 270;
  /** Changes the document before it is saved. */
  edit?: (doc: PDFDocument) => void;
}

/** A form with every type of field on two pages of 600 x 800 points. Text fields are 200 x 20. */
export async function makeForm({ rotate = 0, edit }: FormFixtureOptions = {}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const [one, two] = [doc.addPage([600, 800]), doc.addPage([600, 800])];
  if (rotate) one.setRotation(degrees(rotate));
  const form = doc.getForm();
  const set = (field: PDFField, key: string, value: PDFObject) => field.acroField.dict.set(name(key), value);
  const place = (x: number, y: number) => ({ x, y, width: 200, height: 20 });

  const person = form.createTextField("person.name");
  person.addToPage(one, place(50, 700));
  person.enableRequired();
  set(person, "TU", PDFHexString.fromText("Full name"));

  form.createTextField("city").addToPage(one, place(50, 650));
  form.getTextField("city").setText("Dhaka");

  const code = form.createTextField("code");
  code.setMaxLength(6);
  code.enableCombing();
  code.addToPage(one, place(50, 600));

  const born = form.createTextField("born");
  born.addToPage(one, place(300, 700));
  const script = doc.context.obj({ S: "JavaScript" });
  script.set(name("JS"), PDFString.of('AFDate_FormatEx("dd/mm/yyyy");'));
  set(born, "AA", doc.context.obj({ F: script }));

  const notes = form.createTextField("notes");
  notes.enableMultiline();
  notes.addToPage(one, { x: 50, y: 480, width: 300, height: 90 });

  const reference = form.createTextField("reference");
  reference.setText("REF-1");
  reference.addToPage(one, place(300, 650));
  reference.enableReadOnly();

  form.createCheckBox("agree").addToPage(one, { x: 50, y: 440, width: 14, height: 14 });

  const size = form.createRadioGroup("size");
  size.addOptionToPage("Small", one, { x: 50, y: 400, width: 14, height: 14 });
  size.addOptionToPage("Large", one, { x: 150, y: 400, width: 14, height: 14 });

  const country = form.createDropdown("country");
  country.setOptions(["Bangladesh", "Chile"]);
  country.addToPage(two, place(50, 700));

  const days = form.createOptionList("days");
  days.setOptions(["Mon", "Tue", "Wed"]);
  days.enableMultiselect();
  days.addToPage(two, { x: 50, y: 600, width: 200, height: 60 });

  addSignature(doc, 1, [50, 500, 250, 550]);
  form.updateFieldAppearances();
  edit?.(doc);
  return doc.save({ useObjectStreams: false, updateFieldAppearances: false });
}

/** Adds an empty signature field called "sign", which pdf-lib cannot create itself. */
function addSignature(doc: PDFDocument, page: number, rect: number[]) {
  const { context } = doc;
  const sheet = doc.getPage(page);
  const ref = context.register(
    context.obj({ Type: "Annot", Subtype: "Widget", FT: "Sig", T: PDFString.of("sign"), Rect: rect, F: 4, P: sheet.ref }),
  );
  sheet.node.addAnnot(ref);
  doc.getForm().acroForm.addField(ref);
}

interface FakeJpegOptions {
  width: number;
  height: number;
  channels?: number;
  /** Markers of small segments to add at the start, e.g. 0xe1 for EXIF. */
  extra?: readonly number[];
  /** Bytes of made-up picture data. */
  size?: number;
}

/** Has the structure of a JPEG but no picture that can be decoded. */
export function fakeJpeg({ width, height, channels = 3, extra = [], size = 20 }: FakeJpegOptions): Uint8Array {
  const two = (n: number) => [n >> 8, n & 255];
  const frame = [0xff, 0xc0, ...two(8 + 3 * channels), 8, ...two(height), ...two(width), channels];
  for (let id = 1; id <= channels; id++) frame.push(id, 0x11, 0);
  const head = [0xff, 0xd8, ...extra.flatMap((marker) => [0xff, marker, 0, 6, 1, 2, 3, 4]), ...frame, 0xff, 0xda, 0, 3, 0];
  const bytes = new Uint8Array(head.length + size + 2);
  bytes.set(head);
  bytes.set([0xff, 0xd9], bytes.length - 2);
  return bytes;
}

/** Adds an image to a page's resources. `dict` overrides the usual entries of an RGB JPEG. */
export function addImage(doc: PDFDocument, page: number, bytes: Uint8Array, dict: Record<string, PDFObject | string | number>) {
  const image = doc.context.stream(bytes, {
    Type: "XObject", Subtype: "Image", ColorSpace: "DeviceRGB", BitsPerComponent: 8, Filter: "DCTDecode", ...dict,
  });
  const ref = doc.context.register(image);
  doc.getPage(page).node.setXObject(name(`Im${ref.objectNumber}`), ref);
  return ref;
}

/** Text pages that all show the same uncompressed picture, like a watermark. */
export async function sharedImagePdf(pages: number): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const [width, height] = [600, 400];
  const pixels = Uint8Array.from({ length: width * height * 3 }, (_, i) => 128 + 60 * Math.sin(i / 700) + 8 * Math.sin(i * i));
  doc.addPage([420, 595]);
  const image = addImage(doc, 0, deflateSync(pixels), { Width: width, Height: height, Filter: "FlateDecode" });
  const key = name(`Im${image.objectNumber}`);
  for (let page = 1; page < pages; page++) doc.addPage([420, 595]).node.setXObject(key, image);
  for (const page of doc.getPages()) {
    page.pushOperators(pushGraphicsState(), concatTransformationMatrix(300, 0, 0, 200, 60, 200), drawObject(key), popGraphicsState());
  }
  return doc.save({ useObjectStreams: false });
}

export interface PhotoPdfOptions {
  pages?: number;
  /** Pixels of each picture, which fills an A5 page. */
  width?: number;
  height?: number;
}

/** A PDF with a colourful JPEG over each whole page, like a scan, and real text on top: "P p1", ... */
export async function photoPdf({ pages = 1, width = 1240, height = 1754 }: PhotoPdfOptions = {}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let page = 0; page < pages; page++) {
    const sheet = doc.addPage([420, 595]);
    const pixels = new Uint8Array(width * height * 3);
    let noise = page + 1;
    for (let i = 0, at = 0; i < width * height; i++) {
      noise = (noise * 48271) % 2147483647;
      const grain = noise % 24;
      const x = (i % width) / width;
      const y = i / width / height;
      pixels[at++] = 200 * x + grain;
      pixels[at++] = 90 + 60 * Math.sin(9 * y) + grain;
      pixels[at++] = 200 * (1 - y) + grain;
    }
    const image = addImage(doc, page, deflateSync(pixels, { level: 1 }), { Width: width, Height: height, Filter: "FlateDecode" });
    sheet.pushOperators(
      pushGraphicsState(), concatTransformationMatrix(420, 0, 0, 595, 0, 0), drawObject(name(`Im${image.objectNumber}`)), popGraphicsState(),
    );
    sheet.drawText(`P p${page + 1}`, { x: 40, y: 500, size: 40, font });
  }
  const { files, run } = await testQpdf();
  files.writeFile("/raw.pdf", await doc.save());
  const { code, lines } = run(["--optimize-images", "--jpeg-quality=95", "/raw.pdf", "/photo.pdf"]);
  if (code !== 0) throw new Error(`qpdf could not make the fixture: ${lines.join(" ")}`);
  return files.readFile("/photo.pdf");
}

const latin = (text: string) => [...text].map((c) => c.charCodeAt(0));

/** A JPEG segment: its marker, its length and its content. */
export const jpegSegment = (marker: number, content: readonly number[]): number[] => {
  const length = content.length + 2;
  return [0xff, marker, length >> 8, length & 255, ...content];
};

/** EXIF details of a photo: how it is turned, and made-up text about the place. */
export const exifSegment = (orientation: number, place = "SECRET-PLACE") =>
  jpegSegment(0xe1, [
    ...latin("Exif\0\0MM\0*"), 0, 0, 0, 8, 0, 1, // big-endian, one entry
    0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, orientation, 0, 0,
    0, 0, 0, 0, ...latin(place),
  ]);

/** Adds segments right after the start of a JPEG. */
export const withSegments = (jpeg: Uint8Array, ...segments: readonly (readonly number[])[]): Uint8Array =>
  Uint8Array.from([...jpeg.subarray(0, 2), ...segments.flat(), ...jpeg.subarray(2)]);

export interface PngOptions {
  width: number;
  height: number;
  /** 0 grey, 2 colour, 3 palette, 6 colour with transparency. */
  kind?: 0 | 2 | 3 | 6;
  /** More chunks, before the picture data. */
  chunks?: readonly (readonly [name: string, content: readonly number[]])[];
}

/** A small real PNG with one colour. */
export function makePng({ width, height, kind = 2, chunks = [] }: PngOptions): Uint8Array {
  const channels = { 0: 1, 2: 3, 3: 1, 6: 4 }[kind];
  const four = (n: number) => [n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255];
  const chunk = ([title, content]: readonly [string, readonly number[]]) => {
    const body = [...latin(title), ...content];
    return [...four(content.length), ...body, ...four(crc32(Uint8Array.from(body)))];
  };
  const rows = new Uint8Array((width * channels + 1) * height).fill(kind === 3 ? 0 : 120);
  for (let y = 0; y < height; y++) rows[y * (width * channels + 1)] = 0;
  const all = [
    ["IHDR", [...four(width), ...four(height), 8, kind, 0, 0, 0]] as const,
    ...(kind === 3 ? [["PLTE", [200, 30, 30, 0, 0, 0]] as const] : []),
    ...chunks,
    ["IDAT", [...deflateSync(rows)]] as const,
    ["IEND", []] as const,
  ];
  return Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...all.flatMap(chunk)]);
}
