/**
 * PDF fixtures generated in code for unit tests (AGENTS.md > Testing: no large binary fixtures).
 * Test-only: never import this from app code.
 */
import path from "node:path";
import createQpdf from "@neslinesli93/qpdf-wasm";
import {
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFString,
  StandardFonts,
  degrees,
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
