// SPDX-License-Identifier: AGPL-3.0-only
/**
 * The annotations that can be added to a PDF, and the shapes they are drawn with. Pure TypeScript:
 * no DOM, React or pdf-lib. The page editor and the worker both use this, so the saved PDF matches
 * what was shown.
 *
 * Everything is measured on the page as shown (see page-geometry.ts), in points.
 */
import { isCount, isRecord } from "./message-guards";
import type { Point, Size } from "./page-geometry";
import { isOpacity } from "./watermark-layout";

/** A rectangle on the page as shown: x and y are the top-left corner, y goes down. */
export interface Rect extends Point, Size {}

export const MARKUP_KINDS = ["highlight", "underline", "strikethrough"] as const;
export type MarkupKind = (typeof MARKUP_KINDS)[number];

export interface MarkupAnnotation {
  kind: MarkupKind;
  /** One rectangle for each line of text. */
  rects: readonly Rect[];
  /** "#rrggbb", as every colour here. */
  color: string;
}

export interface PenAnnotation {
  kind: "pen";
  points: readonly Point[];
  color: string;
  thickness: number;
}

export interface BoxAnnotation extends Rect {
  kind: "rectangle" | "ellipse";
  color: string;
  thickness: number;
}

export interface LineAnnotation {
  kind: "line" | "arrow";
  from: Point;
  /** An arrow points here. */
  to: Point;
  color: string;
  thickness: number;
}

/** A sticky note: a small icon, and a card with the text. Each has its own place. */
export interface NoteAnnotation extends Point {
  kind: "note";
  /** Top-left corner of the card. */
  card: Point;
  text: string;
  opacity: number;
}

/** Text, drawn by the browser as a picture so that any language and font works. */
export interface TextAnnotation extends Rect {
  kind: "text";
  text: string;
  color: string;
  size: number;
  /** Index into the pictures sent along. */
  picture: number;
}

export interface PictureAnnotation extends Rect {
  kind: "image" | "signature";
  picture: number;
  opacity: number;
}

export type Annotation =
  | MarkupAnnotation
  | PenAnnotation
  | BoxAnnotation
  | LineAnnotation
  | NoteAnnotation
  | TextAnnotation
  | PictureAnnotation;

/** The new annotations of one page. */
export interface PageAnnotations {
  /** 0-based page. */
  index: number;
  /** Width of the page as shown that the annotations were placed on. */
  width: number;
  annotations: readonly Annotation[];
}

/** Side of a note's icon, and the size of its card in the saved PDF. */
export const NOTE_ICON = 24;
export const NOTE_CARD: Size = { width: 200, height: 120 };
export const NOTE_COLOR = "#fde047";
export const NOTE_INK = "#5c4d08";

/** Limits that keep a hostile or runaway job from using all memory. */
export const MAX_ANNOTATIONS = 2000;
export const MAX_PEN_POINTS = 5000;
export const MAX_TEXT_LENGTH = 2000;
const MAX_RECTS = 1000;
/** PDF pages are at most 14,400 points a side. */
const MAX_COORDINATE = 30_000;

/** One cubic curve, from wherever the line is to `to`. */
export interface Curve {
  c1: Point;
  c2: Point;
  to: Point;
}

const middle = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/** Smooth curves through a pen stroke. They start at the first point; a single point gives a dot. */
export function penCurves(points: readonly Point[]): Curve[] {
  const [first] = points;
  if (points.length === 1) return [{ c1: first, c2: first, to: { x: first.x + 0.1, y: first.y } }];
  const curves: Curve[] = [];
  let from = first;
  for (let i = 1; i < points.length; i++) {
    const last = i === points.length - 1;
    // Quadratic curves between the middles, with the drawn points as their control points.
    const control = points[i - 1];
    const to = last ? points[i] : middle(control, points[i]);
    curves.push({ c1: towards(from, control), c2: towards(to, control), to });
    from = to;
  }
  return curves;
}

/** Two thirds of the way: turns a quadratic control point into a cubic one. */
const towards = (from: Point, control: Point): Point => ({
  x: from.x + (2 / 3) * (control.x - from.x),
  y: from.y + (2 / 3) * (control.y - from.y),
});

/** Distance of a curve's control points that makes four curves look like an ellipse. */
const ROUND = 0.5523;

/** An ellipse that fills a rectangle, starting at the middle of its right side. */
export function ellipseCurves({ x, y, width, height }: Rect): { start: Point; curves: Curve[] } {
  const [rx, ry] = [width / 2, height / 2];
  const at = (dx: number, dy: number): Point => ({ x: x + rx + dx * rx, y: y + ry + dy * ry });
  return {
    start: at(1, 0),
    curves: [
      { c1: at(1, ROUND), c2: at(ROUND, 1), to: at(0, 1) },
      { c1: at(-ROUND, 1), c2: at(-1, ROUND), to: at(-1, 0) },
      { c1: at(-1, -ROUND), c2: at(-ROUND, -1), to: at(0, -1) },
      { c1: at(ROUND, -1), c2: at(1, -ROUND), to: at(1, 0) },
    ],
  };
}

/** The two ends of an arrow's head. Both are joined to the arrow's tip. */
export function arrowHead({ from, to, thickness }: Pick<LineAnnotation, "from" | "to" | "thickness">): [Point, Point] {
  const angle = Math.atan2(to.y - from.y, to.x - from.x);
  const length = 8 + thickness * 2.5;
  const end = (turn: number): Point => ({
    x: to.x - length * Math.cos(angle + turn),
    y: to.y - length * Math.sin(angle + turn),
  });
  return [end(0.5), end(-0.5)];
}

/** Where an underline or strikethrough crosses a line of text, from its top (0) to its bottom (1). */
export const RULE_POSITION = { underline: 0.94, strikethrough: 0.58 } as const;
/** Its thickness, relative to the height of the text. */
export const RULE_THICKNESS = 0.08;

/** The note's icon: a sheet with a cut corner, and two lines of writing. */
export function noteIcon({ x, y }: Point): { sheet: Point[]; writing: [Point, Point][] } {
  const at = (dx: number, dy: number): Point => ({ x: x + dx, y: y + dy });
  const [end, cut] = [NOTE_ICON, NOTE_ICON - 7];
  return {
    sheet: [at(0, 0), at(end, 0), at(end, cut), at(cut, end), at(0, end)],
    writing: [
      [at(5, 8), at(19, 8)],
      [at(5, 14), at(14, 14)],
    ],
  };
}

const isCoordinate = (value: unknown): value is number =>
  typeof value === "number" && Math.abs(value) <= MAX_COORDINATE;
const isLength = (value: unknown): value is number => isCoordinate(value) && value > 0;
const isPoint = (value: unknown): boolean => isRecord(value) && isCoordinate(value.x) && isCoordinate(value.y);
const isRect = (value: unknown): boolean =>
  isRecord(value) && isPoint(value) && isLength(value.width) && isLength(value.height);
const isColor = (value: unknown): boolean => typeof value === "string" && /^#[0-9a-f]{6}$/.test(value);
const isText = (value: unknown): boolean => typeof value === "string" && value.length <= MAX_TEXT_LENGTH;
const isThickness = (value: unknown): boolean => isLength(value) && value <= 100;
const isList = (value: unknown, max: number, check: (item: unknown) => boolean): boolean =>
  Array.isArray(value) && value.length > 0 && value.length <= max && value.every(check);

function isAnnotation(value: unknown, pictures: number): value is Annotation {
  if (!isRecord(value)) return false;
  const hasPicture = () => isRect(value) && isCount(value.picture) && value.picture < pictures;
  const hasStroke = () => isColor(value.color) && isThickness(value.thickness);
  switch (value.kind) {
    case "highlight":
    case "underline":
    case "strikethrough":
      return isColor(value.color) && isList(value.rects, MAX_RECTS, isRect);
    case "pen":
      return hasStroke() && isList(value.points, MAX_PEN_POINTS, isPoint);
    case "rectangle":
    case "ellipse":
      return hasStroke() && isRect(value);
    case "line":
    case "arrow":
      return hasStroke() && isPoint(value.from) && isPoint(value.to);
    case "note":
      return isPoint(value) && isPoint(value.card) && isText(value.text) && isOpacity(value.opacity);
    case "text":
      return hasPicture() && isText(value.text) && isColor(value.color) && isLength(value.size);
    case "image":
    case "signature":
      return hasPicture() && isOpacity(value.opacity);
    default:
      return false;
  }
}

/** Whether the pages hold only valid annotations, at least one, and no more than allowed. */
export function arePageAnnotations(value: unknown, pictures: number): value is PageAnnotations[] {
  if (!Array.isArray(value)) return false;
  let total = 0;
  for (const page of value as unknown[]) {
    if (!isRecord(page) || !isCount(page.index) || !isLength(page.width) || !Array.isArray(page.annotations)) return false;
    total += page.annotations.length;
    if (total > MAX_ANNOTATIONS || !page.annotations.every((a) => isAnnotation(a, pictures))) return false;
  }
  return total > 0;
}
