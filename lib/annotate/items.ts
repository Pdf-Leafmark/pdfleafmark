// SPDX-License-Identifier: AGPL-3.0-only
/**
 * The annotations in the page editor, and how they move and change size. Pure TypeScript: no DOM
 * or React. Positions are on the page as shown, in points (see lib/pdf/annotations.ts).
 */
import {
  NOTE_ICON,
  type BoxAnnotation,
  type LineAnnotation,
  type MarkupAnnotation,
  type MarkupKind,
  type NoteAnnotation,
  type PenAnnotation,
  type PictureAnnotation,
  type Rect,
  type TextAnnotation,
  MARKUP_KINDS,
} from "@/lib/pdf/annotations";
import type { Point, Size } from "@/lib/pdf/page-geometry";

interface Placed {
  id: number;
  /** 0-based page. */
  page: number;
}

/** `snapped` marks belong to words, so they can't be moved. */
export type MarkupItem = Placed & MarkupAnnotation & { snapped: boolean };
export type PenItem = Placed & PenAnnotation;
export type BoxItem = Placed & BoxAnnotation;
export type LineItem = Placed & LineAnnotation;
export type NoteItem = Placed & NoteAnnotation;
/** `picture` is the id of a picture kept by the page. */
export type PictureItem = Placed & Omit<PictureAnnotation, "picture"> & { picture: string };
/** Turned into a picture when the PDF is saved. */
export type TextItem = Placed &
  Omit<TextAnnotation, "picture"> & {
    /** A name from the font list. */
    font: string;
    bold: boolean;
    /** From the top of a line to its baseline, relative to the font size. */
    baseline: number;
  };

export type Item = MarkupItem | PenItem | BoxItem | LineItem | NoteItem | PictureItem | TextItem;
export type ItemKind = Item["kind"];

/** An item that has not been added yet. */
export type NewItem = Item extends infer T ? (T extends Item ? Omit<T, keyof Placed> : never) : never;

/** Distance between the lines of a text, relative to its size. */
export const LINE_HEIGHT = 1.25;

export const isMarkup = (kind: string): kind is MarkupKind => (MARKUP_KINDS as readonly string[]).includes(kind);

export function boundsOfPoints(points: readonly Point[]): Rect {
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { x, y } of points) {
    left = Math.min(left, x);
    top = Math.min(top, y);
    right = Math.max(right, x);
    bottom = Math.max(bottom, y);
  }
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/** The upright rectangle around an item. For a note, around its icon. */
export function boundsOf(item: Item): Rect {
  switch (item.kind) {
    case "highlight":
    case "underline":
    case "strikethrough":
      return boundsOfPoints(item.rects.flatMap((r) => [r, { x: r.x + r.width, y: r.y + r.height }]));
    case "pen":
      return boundsOfPoints(item.points);
    case "line":
    case "arrow":
      return boundsOfPoints([item.from, item.to]);
    case "note":
      return { x: item.x, y: item.y, width: NOTE_ICON, height: NOTE_ICON };
    default:
      return { x: item.x, y: item.y, width: item.width, height: item.height };
  }
}

export const canMove = (item: Item): boolean => !(isMarkup(item.kind) && (item as MarkupItem).snapped);

export const canResize = (item: Item): boolean => canMove(item) && item.kind !== "note" && item.kind !== "text";

const clamp = (value: number, min: number, max: number): number => Math.min(Math.max(value, min), max);

/** Moves an item, keeping its middle on the page. A note's card stays where it is. */
export function moveItemBy(item: Item, dx: number, dy: number, page: Size): Item {
  if (!canMove(item)) return item;
  const { x, y, width, height } = boundsOf(item);
  const [middleX, middleY] = [x + width / 2, y + height / 2];
  const right = clamp(middleX + dx, 0, page.width) - middleX;
  const down = clamp(middleY + dy, 0, page.height) - middleY;
  const shift = <T extends Point>(point: T): T => ({ ...point, x: point.x + right, y: point.y + down });
  switch (item.kind) {
    case "highlight":
    case "underline":
    case "strikethrough":
      return { ...item, rects: item.rects.map(shift) };
    case "pen":
      return { ...item, points: item.points.map(shift) };
    case "line":
    case "arrow":
      return { ...item, from: shift(item.from), to: shift(item.to) };
    default:
      return shift(item);
  }
}

export type Handle = "corner" | "from" | "to";

export const handlesOf = (item: Item): readonly Handle[] => {
  if (!canResize(item)) return [];
  return item.kind === "line" || item.kind === "arrow" ? ["from", "to"] : ["corner"];
};

/** Where a handle is. */
export function handlePoint(item: Item, handle: Handle): Point {
  if (handle !== "corner" && (item.kind === "line" || item.kind === "arrow")) return item[handle];
  const { x, y, width, height } = boundsOf(item);
  return { x: x + width, y: y + height };
}

/** Smallest side an item can be given. */
const MIN_SIDE = 8;

/** Drags one of an item's handles by a distance. Pictures keep their proportions. */
export function dragHandle(item: Item, handle: Handle, dx: number, dy: number, page: Size): Item {
  if (item.kind === "line" || item.kind === "arrow") {
    if (handle === "corner") return item;
    const { x, y } = item[handle];
    return { ...item, [handle]: { x: clamp(x + dx, 0, page.width), y: clamp(y + dy, 0, page.height) } };
  }
  if (!canResize(item)) return item;
  const box = boundsOf(item);
  const side = (length: number, change: number) => Math.max(MIN_SIDE, length + change);
  let [width, height] = [side(box.width, dx), side(box.height, dy)];
  if (item.kind === "image" || item.kind === "signature") {
    // Follows whichever direction was dragged furthest, relative to the size.
    const across = width / box.width;
    const down = height / box.height;
    const factor = Math.max(Math.abs(across - 1) >= Math.abs(down - 1) ? across : down, MIN_SIDE / Math.min(box.width, box.height));
    [width, height] = [box.width * factor, box.height * factor];
  }
  if (item.kind === "pen") {
    const scaleX = box.width > 0 ? width / box.width : 1;
    const scaleY = box.height > 0 ? height / box.height : 1;
    const points = item.points.map(({ x, y }) => ({ x: box.x + (x - box.x) * scaleX, y: box.y + (y - box.y) * scaleY }));
    return { ...item, points };
  }
  // A mark that is not snapped to words is one rectangle.
  if ("rects" in item) return { ...item, rects: [{ ...box, width, height }] };
  return { ...item, width, height } as Item;
}

/** The rectangle between two points, whichever way it was dragged. */
export const rectBetween = (a: Point, b: Point): Rect => boundsOfPoints([a, b]);

/** Puts a note's card beside its icon, off the words under it and inside the page. */
export function placeCard(icon: Point, card: Size, page: Size): Point {
  const gap = 12;
  const right = icon.x + NOTE_ICON + gap;
  const left = icon.x - gap - card.width;
  let x = right;
  if (right + card.width > page.width) x = left >= 0 ? left : page.width - card.width;
  const below = icon.y + NOTE_ICON + gap;
  const y = below + card.height > page.height ? icon.y - gap - card.height : below;
  return keepInside({ x, y }, card, page);
}

/** Moves a corner so that a rectangle of this size stays on the page, if it fits. */
export const keepInside = ({ x, y }: Point, size: Size, page: Size): Point => ({
  x: clamp(x, 0, Math.max(0, page.width - size.width)),
  y: clamp(y, 0, Math.max(0, page.height - size.height)),
});
