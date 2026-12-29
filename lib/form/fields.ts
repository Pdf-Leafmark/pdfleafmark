// SPDX-License-Identifier: AGPL-3.0-only
/**
 * The fields of a PDF form and the answers to them, as plain data. Pure TypeScript, shared by the
 * fill tool's page, its worker and unit tests.
 *
 * Names, labels, options and values come from the PDF, so they are untrusted: show them as plain
 * text only.
 */
import type { Rect } from "@/lib/pdf/annotations";

/** One place on a page where a field is shown. A field can have several, all with the same answer. */
export interface Widget {
  /** 0-based. */
  page: number;
  /** On the page as shown, in points from its top-left corner. */
  rect: Rect;
  /** Checkboxes and radio buttons: the answer that this box stands for. Never "". */
  option?: string;
  /** What to call that answer, if the PDF says so. */
  optionLabel?: string;
  /** How far the text is turned on the page as shown, counterclockwise. Left out if it is upright. */
  turned?: 90 | 180 | 270;
}

export interface Choice {
  value: string;
  label: string;
}

interface FieldBase {
  /** Unique in the document. */
  id: string;
  /** The field's full name in the PDF. */
  name: string;
  /** What to call the field: the PDF's own description, or its name. */
  label: string;
  required: boolean;
  readOnly: boolean;
  /** The PDF has an answer but no picture of it, which viewers then draw themselves. */
  undrawn: boolean;
  widgets: readonly Widget[];
}

export interface TextField extends FieldBase {
  type: "text";
  multiline: boolean;
  password: boolean;
  maxLength: number | null;
  /** One box for each character. Needs `maxLength`. */
  comb: boolean;
  /** Text size in points, or null to fit the field. */
  fontSize: number | null;
  align: "left" | "center" | "right";
  /** The date format the form asks for, e.g. "dd/mm/yyyy". */
  dateFormat: string | null;
  /** Colour of the text in the saved PDF, "#rrggbb". */
  color: string;
}

/** Checkboxes: at most one of the widgets' options, and it can be taken away again. */
export interface CheckField extends FieldBase {
  type: "check";
}

export interface RadioField extends FieldBase {
  type: "radio";
}

export interface DropdownField extends FieldBase {
  type: "dropdown";
  options: readonly Choice[];
  /** Other answers can be typed. */
  custom: boolean;
  fontSize: number | null;
  color: string;
}

export interface ListField extends FieldBase {
  type: "list";
  options: readonly Choice[];
  multiple: boolean;
  fontSize: number | null;
  color: string;
}

export interface SignatureField extends FieldBase {
  type: "signature";
  /** Has a certificate-based signature, which is never touched. */
  signed: boolean;
}

export type FormField = TextField | CheckField | RadioField | DropdownField | ListField | SignatureField;

/** Lists: the chosen values. Signatures: the id of a picture. Others: text, "" when empty. */
export type Answer = string | readonly string[];

/** Answers by field id. A missing one is empty. */
export type Answers = Readonly<Record<string, Answer>>;

export const isFillable = (field: FormField): boolean => !field.readOnly && !(field.type === "signature" && field.signed);

export const isFilled = (answer: Answer | undefined): boolean =>
  answer !== undefined && (typeof answer === "string" ? answer.trim() !== "" : answer.length > 0);

export const emptyAnswer = (field: FormField): Answer => (field.type === "list" ? [] : "");

export const sameAnswer = (a: Answer, b: Answer): boolean =>
  typeof a === "string" || typeof b === "string" ? a === b : a.length === b.length && a.every((value, i) => value === b[i]);

/** Whether an answer from elsewhere, such as a file, fits a field. Signatures are pictures, so they never do. */
export function takesAnswer(field: FormField, answer: Answer): boolean {
  if (field.type === "list") {
    if (typeof answer === "string" || new Set(answer).size < answer.length) return false;
    return (field.multiple || answer.length <= 1) && answer.every((one) => field.options.some(({ value }) => value === one));
  }
  if (typeof answer !== "string") return false;
  switch (field.type) {
    case "text":
      return (field.maxLength === null || answer.length <= field.maxLength) && (field.multiline || !/[\r\n]/.test(answer));
    case "check":
    case "radio":
      return answer === "" || field.widgets.some(({ option }) => option === answer);
    case "dropdown":
      return answer === "" || (field.custom && !/[\r\n]/.test(answer)) || field.options.some(({ value }) => value === answer);
    case "signature":
      return false;
  }
}

const SMALLEST_TEXT = 4;

/** Makes text smaller until it fits, because a saved page cannot scroll. */
export function fittingSize(size: number, fits: (size: number) => boolean): number {
  let smaller = size;
  while (smaller > SMALLEST_TEXT && !fits(smaller)) smaller = Math.max(SMALLEST_TEXT, smaller - 0.5);
  return smaller;
}

/** What a field shows for an answer. */
export function shownText(field: TextField | DropdownField, answer: string): string {
  if (field.type === "text") return field.password ? "*".repeat(answer.length) : answer;
  return field.options.find(({ value }) => value === answer)?.label ?? answer;
}

/** The space between lines of text, as a part of its size. */
export const LINE_SPACING = 1.2;

/** The first option to show in a list: the first chosen one if not all of them fit. */
export function firstShownOption({ options }: ListField, chosen: readonly string[], size: number, height: number): number {
  if (options.length * size * LINE_SPACING <= height) return 0;
  return Math.max(0, options.findIndex(({ value }) => chosen.includes(value)));
}

export const missingFields = (fields: readonly FormField[], answers: Answers): FormField[] =>
  fields.filter((field) => field.required && isFillable(field) && !isFilled(answers[field.id]));

/** Takes away the answers to every field that can be filled in. */
export function clearAnswers(fields: readonly FormField[], answers: Answers): Answers {
  const cleared = new Set(fields.filter(isFillable).map(({ id }) => id));
  const kept = Object.entries(answers).filter(([id]) => !cleared.has(id));
  return kept.length === Object.keys(answers).length ? answers : Object.fromEntries(kept);
}

/** The id of a field whose answer differs, or null. */
export function changedField(before: Answers, after: Answers): string | null {
  return Object.keys({ ...before, ...after }).find((id) => before[id] !== after[id]) ?? null;
}

/**
 * Orders fields the way people read: by page, then line by line. Boxes belong to the same line
 * when the middle of one is within the first one's height.
 */
export function inReadingOrder<T extends { widgets: readonly Widget[] }>(fields: readonly T[]): T[] {
  const placed = fields.filter(({ widgets }) => widgets.length > 0);
  const byTop = placed.toSorted(({ widgets: [a] }, { widgets: [b] }) => a.page - b.page || a.rect.y - b.rect.y);
  const lines: T[][] = [];
  for (const field of byTop) {
    const line = lines.at(-1);
    const first = line?.[0].widgets[0];
    const { page, rect } = field.widgets[0];
    if (line && first?.page === page && rect.y + rect.height / 2 < first.rect.y + first.rect.height) line.push(field);
    else lines.push([field]);
  }
  return lines.flatMap((line) => line.toSorted((a, b) => a.widgets[0].rect.x - b.widgets[0].rect.x));
}

/** Largest text used when the PDF leaves the size open. */
const MAX_AUTO_SIZE = 12;
const MIN_AUTO_SIZE = 4;

/** The size of a field's text in points. The editor and the saved PDF both use it. */
export function textSize({ fontSize, multiline }: { fontSize: number | null; multiline?: boolean }, { height }: Rect): number {
  // Some apps write down a size that has nothing to do with the field: one line of huge text in a field for several.
  const usable = fontSize !== null && !(multiline && fontSize > MAX_AUTO_SIZE && fontSize * LINE_SPACING * 2 > height);
  if (usable) return multiline ? fontSize : Math.min(fontSize, height * 0.9);
  return Math.max(Math.min(multiline ? MAX_AUTO_SIZE : height * 0.65, MAX_AUTO_SIZE), MIN_AUTO_SIZE);
}

/**
 * How far around a small box can be pressed, so that it is easy to hit without covering a
 * neighbour: up to a square of `wanted` points, and at most half of the space to the nearest one.
 */
export function pressMargin(rect: Rect, others: readonly Rect[], wanted: number): number {
  const missing = (wanted - Math.min(rect.width, rect.height)) / 2;
  const gaps = others.map((other) => {
    const across = Math.max(other.x - (rect.x + rect.width), rect.x - (other.x + other.width));
    const down = Math.max(other.y - (rect.y + rect.height), rect.y - (other.y + other.height));
    return Math.max(across, down) / 2;
  });
  return Math.max(0, Math.min(missing, ...gaps));
}
