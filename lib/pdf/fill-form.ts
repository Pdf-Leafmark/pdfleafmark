// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Writes answers into the form fields of a PDF. Pure TypeScript on top of pdf-lib, with no DOM or
 * React code, so it runs in a Web Worker in the browser and in Node for unit tests.
 *
 * Only the given fields change. Each gets its answer and a picture of it, so that every viewer
 * shows the same. Text that the built-in font cannot write comes as a drawn picture; the real text
 * is still stored as the answer.
 */
import {
  PDFArray,
  PDFDict,
  PDFHexString,
  PDFName,
  PDFStream,
  StandardFonts,
  TextAlignment,
  clip,
  componentsToColor,
  concatTransformationMatrix,
  degrees,
  drawCheckBox,
  drawObject,
  drawRadioButton,
  drawRectangle,
  drawTextField,
  drawTextLines,
  endPath,
  fill,
  layoutCombedText,
  layoutMultilineText,
  layoutSinglelineText,
  lineTo,
  moveTo,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
  rgb,
  setFillingColor,
  setLineWidth,
  setStrokingColor,
  stroke,
  type Color,
  type PDFDocument,
  type PDFFont,
  type PDFImage,
  type PDFOperator,
  type PDFRef,
} from "pdf-lib";
import {
  LINE_SPACING,
  firstShownOption,
  fittingSize,
  isFillable,
  sameAnswer,
  shownText,
  takesAnswer,
  textSize,
  type Answer,
  type DropdownField,
  type ListField,
  type TextField,
} from "@/lib/form/fields";
import { fitsBuiltInFont } from "@/lib/form/win-ansi";
import { annotatePage } from "./annotate";
import type { Rect } from "./annotations";
import { flattenForm } from "./flatten";
import { FormError, acroFormOf, key, numberOf, parseForm, rectOf, textOf, inherited, type FormWidget, type ParsedField } from "./form-fields";
import { loadSourcePdf, type LoadFailure } from "./load";
import type { Size } from "./page-geometry";
import type { Rotation } from "./rotation";

export type FillFormFailure =
  /** An answer that its field cannot take. The page checks this first, so this is a bug guard. */
  | "range"
  /** A picture is not a PNG that can be read. */
  | "image"
  | LoadFailure;

export class FillFormError extends Error {
  constructor(readonly reason: FillFormFailure) {
    super(`Filling in the form failed: ${reason}`);
    this.name = "FillFormError";
  }
}

export interface FieldAnswer {
  /** The field's id from readForm(). */
  id: string;
  /** Not used for signatures, which only have a picture. */
  answer: Answer;
  /** PNGs, by index: the signature, or the drawn text for each place in the field's `widgets`. */
  pictures?: readonly number[];
}

export interface FillFormOptions {
  /** Turns all fields into normal page content. */
  lock?: boolean;
  /** Called once the file is read and once more after saving: those are the slow steps. */
  onProgress?: (done: number, total: number) => void;
}

/** @param pictures PNGs that the answers refer to by index. */
export async function fillForm(
  bytes: Uint8Array,
  answers: readonly FieldAnswer[],
  pictures: readonly Uint8Array[],
  { lock = false, onProgress }: FillFormOptions = {},
): Promise<{ bytes: Uint8Array; pageCount: number }> {
  const loaded = await loadSourcePdf(bytes);
  if ("failure" in loaded) throw new FillFormError(loaded.failure);
  const { doc, pageCount } = loaded;

  const images: PDFImage[] = [];
  try {
    for (const png of pictures) images.push(await doc.embedPng(png));
  } catch (error) {
    if (error instanceof RangeError) throw error; // out of memory, reported by the worker
    throw new FillFormError("image");
  }

  try {
    const form = parseForm(doc);
    onProgress?.(1, 3);
    const writer = new FormWriter(doc, await doc.embedFont(StandardFonts.Helvetica), images, form.pages);
    const fields = new Map(form.fields.map((field) => [field.data.id, field]));
    for (const answer of answers) {
      const field = fields.get(answer.id);
      if (!field) throw new FillFormError("range");
      writer.write(field, answer);
    }
    writer.finish(lock);
    onProgress?.(2, 3);
    const saved = await doc.save({ updateFieldAppearances: false });
    onProgress?.(3, 3);
    return { bytes: saved, pageCount };
  } catch (error) {
    if (error instanceof RangeError || error instanceof FillFormError) throw error;
    if (error instanceof FormError) throw new FillFormError("range");
    // Broken objects that only fail once they are followed.
    throw new FillFormError("invalid");
  }
}

const ALIGNMENT = { left: TextAlignment.Left, center: TextAlignment.Center, right: TextAlignment.Right } as const;
const BLACK = rgb(0, 0, 0);
/** Behind the chosen options of a list. The same as in drawn pictures (lib/browser/field-pictures.ts). */
const CHOSEN = rgb(0.6, 0.757, 0.855);
/** Space between a field's sides and its text. */
const SIDE = 2;

const colorOf = (hex: string): Color =>
  rgb(...([1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number]));

type Resources = Record<string, Record<string, PDFRef>>;

interface Frame extends Size {
  background: Color | undefined;
  border: Color | undefined;
  borderWidth: number;
}

class FormWriter {
  readonly #stamps: PDFRef[] = [];

  constructor(
    private readonly doc: PDFDocument,
    private readonly font: PDFFont,
    private readonly images: readonly PDFImage[],
    private readonly pages: readonly Size[],
  ) {}

  write(field: ParsedField, { answer, pictures }: FieldAnswer) {
    const { data } = field;
    if (pictures?.some((index) => !this.images[index])) throw new FillFormError("range");
    if (data.type === "signature") {
      const image = pictures && this.images[pictures[0]];
      if (!image || !isFillable(data)) throw new FillFormError("range");
      return this.#sign(field, image);
    }
    // The answer that is already there can always be drawn again, whatever it is.
    if (!sameAnswer(answer, field.answer) && !(isFillable(data) && takesAnswer(data, answer))) throw new FillFormError("range");
    switch (data.type) {
      case "text":
      case "dropdown":
        return this.#text(field, data, String(answer), pictures);
      case "list":
        return this.#list(field, data, [answer].flat(), pictures);
      case "check":
      case "radio":
        return this.#boxes(field, String(answer));
    }
  }

  finish(lock: boolean) {
    const { catalog } = this.doc;
    const form = acroFormOf(this.doc);
    // Adobe's own copy of the form still has the old answers, and apps that know it would show those.
    form?.delete(key("XFA"));
    // Rights that Adobe grants to an exact file. Acrobat refuses to save a changed one that has them.
    const rights = catalog.lookup(key("Perms"));
    if (rights instanceof PDFDict) for (const name of ["UR", "UR3"]) rights.delete(key(name));
    if (lock) flattenForm(this.doc, this.#stamps);
  }

  /** Stores an entry of a field in one place, so that no widget keeps an old one. */
  #set({ dicts, widgets }: ParsedField, name: string, value: Parameters<PDFDict["set"]>[1] | undefined) {
    for (const { dict } of widgets) dict.delete(key(name));
    for (const dict of dicts) {
      if (value === undefined) dict.delete(key(name));
      else dict.set(key(name), value);
    }
  }

  #text(field: ParsedField, data: TextField | DropdownField, answer: string, pictures?: readonly number[]) {
    this.#set(field, "V", answer === "" ? undefined : PDFHexString.fromText(answer));
    this.#set(field, "RV", undefined); // the same text with formatting
    this.#set(field, "I", undefined); // the position of the chosen option
    const text = shownText(data, answer);
    this.#draw(field, fitsBuiltInFont(text), pictures, (frame) => this.#textLook(frame, data, text));
  }

  #textLook(frame: Frame, data: TextField | DropdownField, text: string): PDFOperator[] {
    const { width, height, border } = frame;
    const multiline = data.type === "text" && data.multiline;
    const boxes = data.type === "text" && data.comb ? data.maxLength : null;
    const inside = { x: SIDE, y: 0, width: Math.max(1, width - 2 * SIDE), height };
    const lines = (size: number) =>
      layoutMultilineText(text, { alignment, fontSize: size, font: this.font, bounds: { ...inside, height: height - SIDE } });
    const alignment = data.type === "text" ? ALIGNMENT[data.align] : TextAlignment.Left;
    const fontSize = fittingSize(textSize({ fontSize: data.fontSize, multiline }, { x: 0, y: 0, width, height }), (size) => {
      if (multiline) {
        const written = lines(size);
        return written.lines.length * written.lineHeight <= height - 2 * SIDE;
      }
      return boxes !== null || this.font.widthOfTextAtSize(text.replace(/\s/g, " "), size) <= inside.width;
    });
    let textLines: { encoded: PDFHexString; x: number; y: number }[];
    if (text === "") textLines = [];
    else if (boxes) textLines = layoutCombedText(text.slice(0, boxes), { fontSize, font: this.font, bounds: { ...inside, x: 0, width }, cellCount: boxes }).cells;
    else if (multiline) textLines = lines(fontSize).lines;
    else textLines = [layoutSinglelineText(text, { alignment, fontSize, font: this.font, bounds: inside }).line];

    const operators = drawTextField({
      ...edge(frame),
      color: frame.background,
      borderColor: border,
      textLines,
      textColor: colorOf(data.color),
      font: "Helv",
      fontSize,
    });
    return boxes && border ? [...operators, ...dividers(frame, boxes, border)] : operators;
  }

  #list(field: ParsedField, data: ListField, answer: readonly string[], pictures?: readonly number[]) {
    const chosen = data.options.flatMap(({ value }, i) => (answer.includes(value) ? [i] : []));
    const values = answer.map((value) => PDFHexString.fromText(value));
    const { context } = this.doc;
    this.#set(field, "V", values.length > 1 ? context.obj(values) : values[0]);
    this.#set(field, "I", chosen.length > 0 ? context.obj(chosen) : undefined);
    this.#set(field, "TI", undefined);
    const text = data.options.map(({ label }) => label).join("");
    this.#draw(field, fitsBuiltInFont(text), pictures, (frame) => {
      const { width, height } = frame;
      const fontSize = textSize({ fontSize: data.fontSize, multiline: true }, { x: 0, y: 0, width, height });
      const lineHeight = fontSize * LINE_SPACING;
      const first = firstShownOption(data, answer, fontSize, height);
      const shown = data.options.slice(first, first + Math.ceil(height / lineHeight));
      const top = height - frame.borderWidth;
      return [
        ...emptyFrame(frame),
        pushGraphicsState(),
        rectangle(frame.borderWidth, frame.borderWidth, width - 2 * frame.borderWidth, height - 2 * frame.borderWidth),
        clip(),
        endPath(),
        setFillingColor(CHOSEN),
        ...chosen.flatMap((i) => [rectangle(0, top - (i - first + 1) * lineHeight, width, lineHeight), fill()]),
        ...drawTextLines(
          shown.map(({ label }, i) => ({
            encoded: this.font.encodeText(label.replace(/\s/g, " ")),
            x: SIDE,
            y: top - i * lineHeight - fontSize,
          })),
          { color: colorOf(data.color), font: "Helv", size: fontSize, rotate: degrees(0), xSkew: degrees(0), ySkew: degrees(0) },
        ),
        popGraphicsState(),
      ];
    });
  }

  /** Gives every place of a field a new picture of its answer. */
  #draw(
    { widgets }: ParsedField,
    writable: boolean,
    pictures: readonly number[] | undefined,
    look: (frame: Frame) => PDFOperator[],
  ) {
    if (!writable && !pictures?.length) throw new FillFormError("range");
    let shown = 0;
    for (const widget of widgets) {
      const frame = frameOf(widget);
      if (!frame) continue;
      const image = pictures && this.images[pictures[widget.shown ? shown : 0] ?? pictures[0]];
      if (widget.shown) shown += 1;
      const { context } = this.doc;
      let operators: PDFOperator[];
      if (image) {
        operators = [
          ...emptyFrame(frame),
          pushGraphicsState(),
          concatTransformationMatrix(frame.width, 0, 0, frame.height, 0, 0),
          drawObject("Picture"),
          popGraphicsState(),
        ];
      } else {
        operators = look(frame);
      }
      const resources: Resources = image ? { XObject: { Picture: image.ref } } : { Font: { Helv: this.font.ref } };
      widget.dict.set(key("AP"), context.obj({ N: this.#picture(widget, frame, operators, resources) }));
      // Apps that draw the text again after it is edited there need to know how.
      if (textOf(inherited(widget.dict, "DA")) === null && textOf(acroFormOf(this.doc)?.lookup(key("DA"))) === null) {
        widget.dict.set(key("DA"), PDFHexString.fromText("/Helv 0 Tf 0 g"));
      }
    }
  }

  #picture({ rotation }: FormWidget, frame: Size, operators: PDFOperator[], resources: Resources = {}): PDFRef {
    const { context } = this.doc;
    const stream = context.formXObject(operators, {
      BBox: context.obj([0, 0, frame.width, frame.height]),
      Matrix: context.obj(turn(rotation, frame)),
      Resources: context.obj(resources),
    });
    return context.register(stream);
  }

  #boxes(field: ParsedField, answer: string) {
    this.#set(field, "V", answer === "" ? undefined : PDFName.of(answer));
    if (answer === "") for (const dict of field.dicts) dict.set(key("V"), key("Off"));
    for (const widget of field.widgets) {
      this.#addBoxLook(field, widget);
      widget.dict.set(key("AS"), PDFName.of(widget.state === answer ? answer : "Off"));
    }
  }

  /** Draws a box that has no picture of its ticked state. */
  #addBoxLook({ data }: ParsedField, widget: FormWidget) {
    const looks = widget.dict.lookup(key("AP"));
    const states = looks instanceof PDFDict ? looks.lookup(key("N")) : undefined;
    if (states instanceof PDFDict && states.lookup(PDFName.of(widget.state)) instanceof PDFStream) return;
    const frame = frameOf(widget);
    if (!frame) return;
    const { width, height, borderWidth, background: color, border: borderColor } = frame;
    const draw = (filled: boolean) =>
      this.#picture(
        widget,
        frame,
        data.type === "radio"
          ? drawRadioButton({ x: width / 2, y: height / 2, width: width - borderWidth, height: height - borderWidth, borderWidth, dotColor: BLACK, color, borderColor, filled })
          : drawCheckBox({ ...edge(frame), thickness: 1.5, markColor: BLACK, color, borderColor, filled }),
      );
    widget.dict.set(key("AP"), this.doc.context.obj({ N: { [widget.state]: draw(true), Off: draw(false) } }));
  }

  /** Puts the picture of a signature over the field, as large as fits. The field itself stays unsigned. */
  #sign({ data }: ParsedField, image: PDFImage) {
    for (const { page, rect } of data.widgets) {
      const annotation = { kind: "signature", ...contain(image, rect), picture: 0, opacity: 1 } as const;
      this.#stamps.push(...annotatePage(this.doc, this.doc.getPage(page), this.pages[page].width, [image], [annotation]));
    }
  }
}

function contain(image: Size, { x, y, width, height }: Rect): Rect {
  const scale = Math.min(width / image.width, height / image.height);
  const size = { width: image.width * scale, height: image.height * scale };
  return { x: x + (width - size.width) / 2, y: y + (height - size.height) / 2, ...size };
}

/** Turns a picture drawn upright, so that it reads upright on a turned page. */
function turn(rotation: Rotation, { width, height }: Size): number[] {
  switch (rotation) {
    case 0:
      return [1, 0, 0, 1, 0, 0];
    case 90:
      return [0, 1, -1, 0, height, 0];
    case 180:
      return [-1, 0, 0, -1, width, height];
    case 270:
      return [0, -1, 1, 0, 0, width];
  }
}

/** Where to draw the edge, so that all of it is inside. */
const edge = ({ width, height, borderWidth }: Frame) => ({
  x: borderWidth / 2,
  y: borderWidth / 2,
  width: width - borderWidth,
  height: height - borderWidth,
  borderWidth,
  padding: 0,
});

/** The background and border alone. */
const emptyFrame = (frame: Frame) =>
  drawRectangle({
    ...edge(frame),
    color: frame.background,
    borderColor: frame.border,
    rotate: degrees(0),
    xSkew: degrees(0),
    ySkew: degrees(0),
  });

/** The size, background and border of a field, as its text runs. */
function frameOf({ dict, rotation }: FormWidget): Frame | null {
  const rect = rectOf(dict);
  if (!rect) return null;
  const [width, height] = [rect[2] - rect[0], rect[3] - rect[1]];
  if (!(width > 0) || !(height > 0)) return null;
  const look = dict.lookup(key("MK"));
  const color = (name: string): Color | undefined => {
    const list = look instanceof PDFDict ? numbersOf(look, name) : null;
    return list ? componentsToColor(list) : undefined;
  };
  const style = dict.lookup(key("BS"));
  const border = color("BC");
  const thickness = (style instanceof PDFDict ? numberOf(style.lookup(key("W"))) : numbersOf(dict, "Border")?.[2]) ?? 1;
  return {
    ...(rotation % 180 === 0 ? { width, height } : { width: height, height: width }),
    background: color("BG"),
    border: thickness > 0 ? border : undefined,
    borderWidth: border ? Math.max(0, thickness) : 0,
  };
}

function numbersOf(dict: PDFDict, name: string): number[] | null {
  const list = dict.lookup(key(name));
  if (!(list instanceof PDFArray)) return null;
  const values = list.asArray().map((_, i) => numberOf(list.lookup(i)));
  return values.length > 0 && values.every((n) => n !== null) ? values : null;
}

/** The lines between the boxes of a field with one box for each character. */
function dividers({ width, height, borderWidth }: Frame, boxes: number, color: Color): PDFOperator[] {
  const lines = Array.from({ length: boxes - 1 }, (_, i) => ((i + 1) * width) / boxes);
  return [
    pushGraphicsState(),
    setStrokingColor(color),
    setLineWidth(borderWidth),
    ...lines.flatMap((x) => [moveTo(x, 0), lineTo(x, height), stroke()]),
    popGraphicsState(),
  ];
}
