// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Finds the form fields of a PDF. Pure TypeScript on top of pdf-lib, with no DOM or React code, so
 * it runs in a Web Worker in the browser and in Node for unit tests.
 *
 * It starts from what is on the pages instead of from the form's own list, because that is what
 * viewers show: damaged forms often miss fields in the list. Scripts in the PDF are never run. Two
 * of them are only recognised by their text: a date format, and that a field is calculated.
 */
import {
  PDFArray,
  PDFBool,
  PDFDict,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFRef,
  PDFString,
  decodePDFRawStream,
  pdfDocEncodingDecode,
  utf16Decode,
  type PDFDocument,
  type PDFObject,
  type PDFPage,
} from "pdf-lib";
import { isFillable, isFilled, type Answer, type Answers, type Choice, type FormField, type Widget } from "@/lib/form/fields";
import { loadSourcePdf, type LoadFailure } from "./load";
import { fromPdfPoint, shownSize, visibleBox, type Size } from "./page-geometry";
import { normaliseRotation, type Rotation } from "./rotation";

export type FormFailure =
  /** There is nothing to fill in. */
  | "no-fields"
  /** The form only exists in Adobe's XFA format, which has no real fields. */
  | "xfa"
  | "too-many"
  | LoadFailure;

export class FormError extends Error {
  constructor(readonly reason: FormFailure) {
    super(`Reading the form failed: ${reason}`);
    this.name = "FormError";
  }
}

/** What the page needs to know about a form. */
export interface FormData {
  fields: readonly FormField[];
  /** The answers that are already in the PDF. */
  answers: Answers;
  /** The size of every page as shown, in points. */
  pages: readonly Size[];
  /** pdf.js's names for the fields that the page draws itself. */
  covered: readonly string[];
  /** The PDF has scripts that calculate answers, which are not run. */
  calculated: boolean;
  /** The PDF has a certificate-based signature. */
  signed: boolean;
}

/** One place of a field in the PDF. */
export interface FormWidget {
  dict: PDFDict;
  ref: PDFRef | null;
  /** 0-based. */
  page: number;
  /** Not hidden, and has a size. */
  shown: boolean;
  /** How far the content is turned on the page, counterclockwise. */
  rotation: Rotation;
  /** Checkboxes and radio buttons: the name of the state in which this box is ticked. */
  state: string;
}

export interface ParsedField {
  data: FormField;
  answer: Answer;
  /** Where the answer is stored. Several when fields share a name. */
  dicts: PDFDict[];
  /** All places, also hidden ones. */
  widgets: FormWidget[];
}

/** Far more than any real form. Protects the page from hostile files. */
const MAX_WIDGETS = 10_000;
const MAX_LEVELS = 50;
const MAX_LABEL = 300;

/** Field flags (PDF 32000-1, 12.7). */
const READ_ONLY = 1;
const REQUIRED = 1 << 1;
const MULTILINE = 1 << 12;
const PASSWORD = 1 << 13;
const RADIO = 1 << 15;
const PUSH_BUTTON = 1 << 16;
const COMBO = 1 << 17;
const EDITABLE = 1 << 18;
const FILE_SELECT = 1 << 20;
const MULTI_SELECT = 1 << 21;
const COMB = 1 << 24;

/** Annotation flags: hidden, or not shown on a screen. */
const NOT_SHOWN = 2 | 32;

export const key = (name: string) => PDFName.of(name);

/** The answer to an entry that can come from a field's parents. */
export function inherited(dict: PDFDict, name: string): PDFObject | undefined {
  let level: PDFObject | undefined = dict;
  for (let i = 0; level instanceof PDFDict && i < MAX_LEVELS; i++) {
    const value = level.lookup(key(name));
    if (value) return value;
    level = level.lookup(key("Parent"));
  }
  return undefined;
}

export function textOf(value: PDFObject | undefined): string | null {
  try {
    if (value instanceof PDFString || value instanceof PDFHexString || value instanceof PDFName) return value.decodeText();
    if (value instanceof PDFRawStream) {
      const bytes = decodePDFRawStream(value).decode();
      const wide = (bytes[0] === 0xfe && bytes[1] === 0xff) || (bytes[0] === 0xff && bytes[1] === 0xfe);
      return wide ? utf16Decode(bytes) : pdfDocEncodingDecode(bytes);
    }
  } catch {
    // Malformed text counts as none.
  }
  return null;
}

export const numberOf = (value: PDFObject | undefined): number | null =>
  value instanceof PDFNumber && Number.isFinite(value.asNumber()) ? value.asNumber() : null;

export function rectOf(dict: PDFDict, name = "Rect"): [number, number, number, number] | null {
  const list = dict.lookup(key(name));
  if (!(list instanceof PDFArray) || list.size() !== 4) return null;
  const numbers = [0, 1, 2, 3].map((i) => numberOf(list.lookup(i)));
  if (numbers.some((n) => n === null)) return null;
  const [a, b, c, d] = numbers as number[];
  return [Math.min(a, c), Math.min(b, d), Math.max(a, c), Math.max(b, d)];
}

const dictOf = (value: PDFObject | undefined): PDFDict | null => (value instanceof PDFDict ? value : null);

export const acroFormOf = (doc: PDFDocument): PDFDict | null => dictOf(doc.catalog.lookup(key("AcroForm")));

/** The entries of a page's list of annotations that are not broken. */
export function annotationsOf(page: PDFPage): { dict: PDFDict; entry: PDFObject }[] {
  const list = page.node.lookup(key("Annots"));
  if (!(list instanceof PDFArray)) return [];
  return list.asArray().flatMap((entry) => {
    const dict = page.doc.context.lookup(entry);
    return dict instanceof PDFDict ? [{ dict, entry }] : [];
  });
}

export const isWidget = (dict: PDFDict): boolean => dict.lookup(key("Subtype")) === key("Widget");

export const isShown = (dict: PDFDict): boolean => ((numberOf(dict.lookup(key("F"))) ?? 0) & NOT_SHOWN) === 0;

/** The dictionary that holds the field's name and answer: the widget itself or one of its parents. */
function fieldOf(widget: PDFDict): PDFDict {
  let level = widget;
  for (let i = 0; i < MAX_LEVELS && !level.has(key("T")); i++) {
    const parent = level.lookup(key("Parent"));
    if (!(parent instanceof PDFDict)) return widget;
    level = parent;
  }
  return level;
}

function fullName(field: PDFDict): string {
  const names: string[] = [];
  let level: PDFObject | undefined = field;
  for (let i = 0; level instanceof PDFDict && i < MAX_LEVELS; i++) {
    const name = textOf(level.lookup(key("T")));
    if (name) names.unshift(name);
    level = level.lookup(key("Parent"));
  }
  return names.join(".");
}

function labelOf(value: PDFObject | undefined): string | null {
  const text = textOf(value)?.replace(/\s+/g, " ").trim();
  return text ? text.slice(0, MAX_LABEL) : null;
}

/** The name of a box's ticked state, from its appearances. */
function tickedState(widget: PDFDict): string | null {
  const looks = dictOf(widget.lookup(key("AP")));
  for (const kind of ["N", "D"]) {
    const states = dictOf(looks?.lookup(key(kind)));
    const state = states?.keys().map((name) => name.decodeText()).find((name) => name !== "Off");
    if (state) return state;
  }
  return null;
}

function choicesOf(value: PDFObject | undefined): Choice[] {
  if (!(value instanceof PDFArray)) return [];
  return value.asArray().flatMap((_, i) => {
    const option = value.lookup(i);
    const [exported, shown] = option instanceof PDFArray ? [textOf(option.lookup(0)), textOf(option.lookup(1))] : [textOf(option), null];
    return exported === null ? [] : [{ value: exported, label: shown ?? exported }];
  });
}

/** How many numbers come before each colour operator: grey, RGB and CMYK. */
const COLOR_PARTS = new Map([["g", 1], ["rg", 3], ["k", 4]]);
const MAX_FONT_SIZE = 200;

/** Text size and colour from a field's default appearance, such as "/Helv 10 Tf 0 0 1 rg". */
export function textLook(look: string): { fontSize: number | null; color: string } {
  // Split into words, because one pattern for all of it can be very slow on hostile text.
  const words = look.replaceAll("/", " /").trim().split(/\s+/);
  const size = Number(words[words.indexOf("Tf") - 1]);
  const operator = words.findIndex((word) => COLOR_PARTS.has(word));
  const count = COLOR_PARTS.get(words[operator]) ?? 0;
  const numbers = words.slice(Math.max(0, operator - count), Math.max(0, operator));
  const parts = numbers.every((word) => /^[\d.]+$/.test(word)) ? numbers.map((n) => Math.min(1, Number(n) || 0)) : [];
  let rgb = [0, 0, 0];
  if (parts.length === count) {
    if (count === 1) rgb = [parts[0], parts[0], parts[0]];
    if (count === 3) rgb = parts;
    if (count === 4) rgb = parts.slice(0, 3).map((n) => (1 - n) * (1 - parts[3]));
  }
  return {
    fontSize: size > 0 ? Math.min(size, MAX_FONT_SIZE) : null,
    color: `#${rgb.map((n) => Math.round(n * 255).toString(16).padStart(2, "0")).join("")}`,
  };
}

/** Acrobat's numbered date formats, used by AFDate_Format(). */
const NUMBERED_DATES = [
  "m/d", "m/d/yy", "mm/dd/yy", "mm/yy", "d-mmm", "d-mmm-yy", "dd-mmm-yy", "yy-mm-dd", "mmm-yy", "mmmm-yy", "mmm d, yyyy", "mmmm d, yyyy",
] as const;

/** The date format in the text of a formatting script. The script is not run. */
export function dateFormatOf(script: string): string | null {
  const named = /^\s*AFDate_(?:Format|Keystroke)Ex\(\s*["']([a-z ,./-]{1,40})["']\s*\)/i.exec(script);
  if (named) return /[dmy]/.test(named[1]) ? named[1] : null;
  const numbered = /^\s*AFDate_(?:Format|Keystroke)\(\s*(\d{1,2})\s*\)/.exec(script);
  return numbered ? (NUMBERED_DATES[Number(numbered[1])] ?? null) : null;
}

/** The text of the script that runs at an event of a field: F to format, C to calculate. */
function scriptOf(field: PDFDict, widget: PDFDict, event: string): string | null {
  const actions = dictOf(field.lookup(key("AA"))) ?? dictOf(widget.lookup(key("AA")));
  return textOf(dictOf(actions?.lookup(key(event)))?.lookup(key("JS")));
}

interface Found {
  type: string;
  flags: number;
  name: string;
  widgets: (FormWidget & { field: PDFDict; data: Widget })[];
}

/** Everything about the form in an open document. Reading and saving both use it, so that whatever is shown can be saved. */
export function parseForm(doc: PDFDocument): { fields: ParsedField[]; pages: Size[]; calculated: boolean } {
  const pages: Size[] = [];
  const found = new Map<string, Found>();
  const seen = new Set<PDFDict>();

  doc.getPages().forEach((page, index) => {
    const box = visibleBox(page);
    const turned = normaliseRotation(page.getRotation().angle);
    pages.push(shownSize(box, turned));
    for (const { dict, entry } of annotationsOf(page)) {
      if (!isWidget(dict) || seen.has(dict)) continue;
      seen.add(dict);
      if (seen.size > MAX_WIDGETS) throw new FormError("too-many");
      const type = textOf(inherited(dict, "FT"));
      const flags = numberOf(inherited(dict, "Ff")) ?? 0;
      const rect = rectOf(dict);
      if (!type || !rect || (type === "Btn" && flags & PUSH_BUTTON)) continue;

      const field = fieldOf(dict);
      const name = fullName(field);
      const from = fromPdfPoint([rect[0], rect[1]], box, turned);
      const to = fromPdfPoint([rect[2], rect[3]], box, turned);
      const size = { width: Math.abs(to.x - from.x), height: Math.abs(to.y - from.y) };
      const rotation = normaliseRotation(numberOf(dictOf(dict.lookup(key("MK")))?.lookup(key("R"))) ?? turned);
      const id = `${type} ${name || `unnamed ${seen.size}`}`;
      const group = found.get(id) ?? { type, flags, name, widgets: [] };
      found.set(id, group);
      group.widgets.push({
        field,
        dict,
        ref: entry instanceof PDFRef ? entry : null,
        page: index,
        shown: isShown(dict) && size.width >= 1 && size.height >= 1,
        rotation,
        state: "",
        data: {
          page: index,
          rect: { x: Math.min(from.x, to.x), y: Math.min(from.y, to.y), ...size },
          ...(rotation !== turned && { turned: normaliseRotation(rotation - turned) as Widget["turned"] }),
        },
      });
    }
  });

  const form = acroFormOf(doc);
  const drawAgain = form?.lookup(key("NeedAppearances")) === PDFBool.True;
  const defaultLook = textOf(form?.lookup(key("DA")));
  const order = form?.lookup(key("CO"));
  const calculatedFields = new Set(order instanceof PDFArray ? order.asArray().map((_, i) => order.lookup(i)) : []);

  let calculated = false;
  const fields = [...found.values()].flatMap((group, i): ParsedField[] => {
    const parsed = parseField(group, `f${i}`, { drawAgain, defaultLook, calculatedFields });
    if (!parsed) return [];
    calculated ||= parsed.calculated;
    return [parsed.field];
  });
  return { fields, pages, calculated };
}

type WithoutUndrawn<F> = F extends FormField ? Omit<F, "undrawn"> : never;
type FieldData = WithoutUndrawn<FormField>;

interface FormDefaults {
  drawAgain: boolean;
  defaultLook: string | null;
  calculatedFields: ReadonlySet<PDFObject | undefined>;
}

function parseField(
  { type, flags, name, widgets }: Found,
  id: string,
  { drawAgain, defaultLook, calculatedFields }: FormDefaults,
): { field: ParsedField; calculated: boolean } | null {
  const [{ dict: widget, field }] = widgets;
  const has = (flag: number) => (flags & flag) !== 0;
  const calculated = scriptOf(field, widget, "C") !== null || calculatedFields.has(field);
  const value = inherited(widget, "V");
  const isBox = type === "Btn";

  if (isBox) {
    const labels = inherited(widget, "Opt");
    widgets.forEach((one, i) => {
      one.state = tickedState(one.dict) ?? (widgets.length === 1 ? "Yes" : String(i));
      const own = one.dict === field ? null : labelOf(one.dict.lookup(key("TU")));
      const label = own ?? (labels instanceof PDFArray ? labelOf(labels.lookup(i)) : null);
      one.data = { ...one.data, option: one.state, ...(label && { optionLabel: label }) };
    });
  }

  const base = {
    id,
    name,
    label: labelOf(field.lookup(key("TU"))) ?? labelOf(widget.lookup(key("TU"))) ?? (name.slice(0, MAX_LABEL) || "Unnamed field"),
    required: has(REQUIRED),
    // A calculated answer would otherwise stay empty, because its script is not run.
    readOnly: has(READ_ONLY) && !calculated,
    widgets: widgets.filter(({ shown }) => shown).map(({ data }) => data),
  };
  const look = textLook(textOf(inherited(widget, "DA")) ?? defaultLook ?? "");
  const finish = (data: FieldData, answer: Answer) => {
    const undrawn = isFilled(answer) && (drawAgain || widgets.some(({ dict }) => !dictOf(dict.lookup(key("AP")))?.lookup(key("N"))));
    const dicts = [...new Set(widgets.map((one) => one.field))];
    return { field: { data: { ...data, undrawn }, answer, dicts, widgets }, calculated };
  };

  switch (type) {
    case "Tx": {
      const maxLength = numberOf(inherited(widget, "MaxLen"));
      const limited = maxLength !== null && Number.isInteger(maxLength) && maxLength > 0;
      const text = {
        ...base,
        ...look,
        type: "text" as const,
        readOnly: base.readOnly || has(FILE_SELECT),
        multiline: has(MULTILINE),
        password: has(PASSWORD),
        maxLength: limited ? maxLength : null,
        comb: limited && has(COMB) && !has(MULTILINE | PASSWORD | FILE_SELECT),
        align: (["left", "center", "right"] as const)[numberOf(inherited(widget, "Q")) ?? 0] ?? "left",
        dateFormat: dateFormatOf(scriptOf(field, widget, "F") ?? scriptOf(field, widget, "K") ?? ""),
      };
      return finish(text, (textOf(value) ?? "").replace(/\r\n?/g, "\n"));
    }
    case "Btn": {
      const stored = textOf(value);
      const states = widgets.map(({ state }) => state);
      const ticked = widgets.find(({ dict }) => ![null, "Off"].includes(textOf(dict.lookup(key("AS")))));
      const answer = stored !== null && states.includes(stored) ? stored : stored === "Off" ? "" : (ticked?.state ?? "");
      return finish({ ...base, type: has(RADIO) ? "radio" : "check" }, answer);
    }
    case "Ch": {
      const options = choicesOf(inherited(widget, "Opt"));
      // Some apps store the label instead of the value.
      const known = (text: string) =>
        options.some((option) => option.value === text) ? text : (options.find(({ label }) => label === text)?.value ?? text);
      const stored = value instanceof PDFArray ? value.asArray().map((_, i) => textOf(value.lookup(i))) : [textOf(value)];
      const chosen = stored.filter((text) => text !== null && text !== "").map((text) => known(text!));
      if (has(COMBO)) return finish({ ...base, ...look, type: "dropdown", options, custom: has(EDITABLE) }, chosen[0] ?? "");
      return finish({ ...base, ...look, type: "list", options, multiple: has(MULTI_SELECT) }, chosen);
    }
    case "Sig":
      return finish({ ...base, type: "signature", signed: value instanceof PDFDict }, "");
    default:
      return null;
  }
}

/** The name that pdf.js gives an annotation. */
const pdfjsId = ({ objectNumber, generationNumber }: PDFRef) => `${objectNumber}R${generationNumber || ""}`;

/** Reads the form in a PDF, or rejects with a FormError. */
export async function readForm(bytes: Uint8Array): Promise<FormData> {
  const loaded = await loadSourcePdf(bytes);
  if ("failure" in loaded) throw new FormError(loaded.failure);
  const { doc } = loaded;
  let form: ReturnType<typeof parseForm>;
  try {
    form = parseForm(doc);
  } catch (error) {
    if (error instanceof RangeError || error instanceof FormError) throw error;
    throw new FormError("invalid");
  }
  const shown = form.fields.filter(({ data }) => data.widgets.length > 0);
  if (!shown.some(({ data }) => isFillable(data))) {
    throw new FormError(shown.length === 0 && acroFormOf(doc)?.has(key("XFA")) ? "xfa" : "no-fields");
  }
  return {
    fields: shown.map(({ data }) => data),
    answers: Object.fromEntries(shown.filter(({ answer }) => isFilled(answer)).map(({ data, answer }) => [data.id, answer])),
    pages: form.pages,
    covered: shown
      .filter(({ data }) => isFillable(data) && data.type !== "signature")
      .flatMap(({ widgets }) => widgets.flatMap(({ ref, shown: visible }) => (ref && visible ? [pdfjsId(ref)] : []))),
    calculated: form.calculated,
    signed: form.fields.some(({ data }) => data.type === "signature" && data.signed),
  };
}
