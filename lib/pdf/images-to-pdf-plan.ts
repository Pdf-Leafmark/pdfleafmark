// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Where each image goes in a PDF made of images. Pure TypeScript, used by both the preview and the
 * worker, so they always agree. Sizes are in points (1/72 inch), measured from the top-left corner.
 */
import type { Point, Size } from "./page-geometry";
import { ROTATIONS, type Rotation } from "./rotation";
import { safeBaseName, uniqueNames } from "./split-plan";

/** The part of an image to keep, as fractions of its size, from the top-left corner. */
export interface Crop {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export const FULL_CROP: Crop = { left: 0, top: 0, right: 1, bottom: 1 };

export interface ImageShape extends Size {
  /** Turned by the visitor, clockwise, after cropping. */
  rotation: Rotation;
  crop: Crop | null;
}

const mm = (width: number, height: number): Size => ({ width: (width * 72) / 25.4, height: (height * 72) / 25.4 });
const inches = (width: number, height: number): Size => ({ width: width * 72, height: height * 72 });

/** Upright paper sizes. */
const PAPER_SIZES = {
  a0: mm(841, 1189),
  a1: mm(594, 841),
  a2: mm(420, 594),
  a3: mm(297, 420),
  a4: mm(210, 297),
  a5: mm(148, 210),
  a6: mm(105, 148),
  letter: inches(8.5, 11),
  legal: inches(8.5, 14),
  tabloid: inches(11, 17),
  executive: inches(7.25, 10.5),
  "half-letter": inches(5.5, 8.5),
} as const;

export type Paper = keyof typeof PAPER_SIZES;
/** "fit" gives each page the shape of its image. */
export type PageSizeChoice = Paper | "fit";
export type Orientation = "auto" | "portrait" | "landscape";
export type Margin = "none" | "small" | "large";

export interface Layout {
  size: PageSizeChoice;
  orientation: Orientation;
  margin: Margin;
  /** 1 when the page fits its image. */
  perPage: number;
}

/** Sizes with a name for the list, in groups. */
export const PAPER_GROUPS: readonly { label: string; papers: readonly { value: Paper; label: string }[] }[] = [
  {
    label: "ISO A series",
    papers: [
      { value: "a0", label: "A0 (841 × 1189 mm)" },
      { value: "a1", label: "A1 (594 × 841 mm)" },
      { value: "a2", label: "A2 (420 × 594 mm)" },
      { value: "a3", label: "A3 (297 × 420 mm)" },
      { value: "a4", label: "A4 (210 × 297 mm)" },
      { value: "a5", label: "A5 (148 × 210 mm)" },
      { value: "a6", label: "A6 (105 × 148 mm)" },
    ],
  },
  {
    label: "North American",
    papers: [
      { value: "letter", label: "Letter (8.5 × 11 in)" },
      { value: "legal", label: "Legal (8.5 × 14 in)" },
      { value: "tabloid", label: "Tabloid / Ledger (11 × 17 in)" },
      { value: "executive", label: "Executive (7.25 × 10.5 in)" },
      { value: "half-letter", label: "Half Letter (5.5 × 8.5 in)" },
    ],
  },
];

const MARGINS: Record<Margin, number> = { none: 0, small: 28, large: 57 };
/** Smallest space between images on the same page. */
const MIN_GAP = 10;
/** With "fit", the longest side of every image is as long as A4's, so pages look alike whatever their pixels. */
const FIT_SIDE = PAPER_SIZES.a4.height;

export const MAX_PER_PAGE = 20;

/** The typed number of images per page, or null if it can't be used. */
export function parsePerPage(text: string): number | null {
  const value = /^\s*\d{1,3}\s*$/.test(text) ? Number(text) : 0;
  return value >= 1 && value <= MAX_PER_PAGE ? value : null;
}

/** A point of an image, as fractions of its size, after turning the image clockwise. */
export function turnPoint({ x, y }: Point, rotation: Rotation): Point {
  switch (rotation) {
    case 0:
      return { x, y };
    case 90:
      return { x: 1 - y, y: x };
    case 180:
      return { x: 1 - x, y: 1 - y };
    case 270:
      return { x: y, y: 1 - x };
  }
}

/** The same part of the image after turning the image clockwise. */
export function turnCrop({ left, top, right, bottom }: Crop, rotation: Rotation): Crop {
  const a = turnPoint({ x: left, y: top }, rotation);
  const b = turnPoint({ x: right, y: bottom }, rotation);
  return { left: Math.min(a.x, b.x), top: Math.min(a.y, b.y), right: Math.max(a.x, b.x), bottom: Math.max(a.y, b.y) };
}

/** The size of an image after cropping and turning it. */
export function finalSize({ width, height, rotation, crop }: ImageShape): Size {
  const { left, top, right, bottom } = crop ?? FULL_CROP;
  const kept = { width: width * (right - left), height: height * (bottom - top) };
  return rotation % 180 === 0 ? kept : { width: kept.height, height: kept.width };
}

export interface PlacedImage extends Size, Point {
  /** 0-based position in the list of images. */
  index: number;
}

export interface PlannedPage extends Size {
  images: PlacedImage[];
}

interface Grid {
  page: PlannedPage;
  /** How much of the paper the images cover, or -1 if they don't fit. */
  covered: number;
}

function fillGrid(sizes: readonly Size[], first: number, paper: Size, margin: number, cells: number, columns: number): Grid {
  const rows = Math.ceil(cells / columns);
  const gap = cells > 1 ? Math.max(margin / 2, MIN_GAP) : 0;
  const width = (paper.width - 2 * margin - gap * (columns - 1)) / columns;
  const height = (paper.height - 2 * margin - gap * (rows - 1)) / rows;
  if (width <= 0 || height <= 0) return { page: { ...paper, images: [] }, covered: -1 };
  let covered = 0;
  const images = sizes.map((size, i) => {
    const scale = Math.min(width / size.width, height / size.height);
    const placed = { width: size.width * scale, height: size.height * scale };
    covered += placed.width * placed.height;
    return {
      ...placed,
      index: first + i,
      x: margin + (i % columns) * (width + gap) + (width - placed.width) / 2,
      y: margin + Math.floor(i / columns) * (height + gap) + (height - placed.height) / 2,
    };
  });
  return { page: { ...paper, images }, covered };
}

/** The first of the grids that covers clearly more than the ones before it. */
const largest = (grids: readonly Grid[]) => grids.reduce((best, grid) => (grid.covered > best.covered * 1.001 ? grid : best));

function fitPage(size: Size, index: number, margin: number): PlannedPage {
  const scale = FIT_SIDE / Math.max(size.width, size.height);
  const width = size.width * scale;
  const height = size.height * scale;
  return { width: width + 2 * margin, height: height + 2 * margin, images: [{ index, x: margin, y: margin, width, height }] };
}

/** One entry per page. The images on a page are as large as possible, in rows from the top left. */
export function planPages(shapes: readonly ImageShape[], { size, orientation, margin, perPage }: Layout): PlannedPage[] {
  const sizes = shapes.map(finalSize);
  const space = MARGINS[margin];
  if (size === "fit") return sizes.map((image, index) => fitPage(image, index, space));

  const upright = PAPER_SIZES[size];
  const sheets = {
    portrait: [upright],
    landscape: [{ width: upright.height, height: upright.width }],
    auto: [upright, { width: upright.height, height: upright.width }],
  }[orientation];
  const pages: PlannedPage[] = [];
  for (let first = 0; first < sizes.length; first += perPage) {
    const group = sizes.slice(first, first + perPage);
    const grids = sheets.flatMap((sheet) =>
      Array.from({ length: perPage }, (_, i) => fillGrid(group, first, sheet, space, perPage, i + 1)),
    );
    pages.push(largest(grids).page);
  }
  return pages;
}

export type SortOrder = "name-up" | "name-down" | "date-up" | "date-down";

/** Sorted copy. Numbers in names count as numbers, so "scan-2" comes before "scan-10". */
export function sortImages<T extends { file: { name: string; lastModified: number } }>(images: readonly T[], order: SortOrder): T[] {
  const names = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
  const direction = order.endsWith("up") ? 1 : -1;
  const compare = order.startsWith("name")
    ? (a: T, b: T) => names.compare(a.file.name, b.file.name)
    : (a: T, b: T) => a.file.lastModified - b.file.lastModified;
  return [...images].sort((a, b) => direction * compare(a, b));
}

const withoutExtension = (name: string) => name.replace(/\.[a-z0-9]{2,4}$/i, "");

const pdfName = (imageName: string) => `${safeBaseName(withoutExtension(imageName))}.pdf`;

export const ZIP_NAME = "images-pdfs.zip";

/** Download name of a single PDF. */
export const onePdfName = (imageNames: readonly string[]) => (imageNames.length === 1 ? pdfName(imageNames[0]) : "images.pdf");

/** One name per PDF, all different: after the image, or with a number if there are several images in each. */
export function separatePdfNames(imageNames: readonly string[], perPage: number): string[] {
  if (perPage === 1) return uniqueNames(imageNames.map(pdfName));
  const count = Math.ceil(imageNames.length / perPage);
  return Array.from({ length: count }, (_, i) => `images-${String(i + 1).padStart(String(count).length, "0")}.pdf`);
}

const ORIENTATIONS: readonly Orientation[] = ["auto", "portrait", "landscape"];

export function isLayout(value: unknown): value is Layout {
  if (typeof value !== "object" || value === null) return false;
  const { size, orientation, margin, perPage } = value as Record<string, unknown>;
  return (
    typeof size === "string" &&
    (size === "fit" || Object.hasOwn(PAPER_SIZES, size)) &&
    ORIENTATIONS.includes(orientation as Orientation) &&
    typeof margin === "string" &&
    Object.hasOwn(MARGINS, margin) &&
    Number.isInteger(perPage) &&
    (perPage as number) >= 1 &&
    (perPage as number) <= MAX_PER_PAGE
  );
}

const isSide = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value > 0;

export function isCrop(value: unknown): value is Crop {
  if (typeof value !== "object" || value === null) return false;
  const { left, top, right, bottom } = value as Record<string, unknown>;
  if (![left, top, right, bottom].every((edge) => typeof edge === "number" && edge >= 0 && edge <= 1)) return false;
  return (left as number) < (right as number) && (top as number) < (bottom as number);
}

export function isImageShape(value: unknown): value is ImageShape {
  if (typeof value !== "object" || value === null) return false;
  const { width, height, rotation, crop } = value as Record<string, unknown>;
  return isSide(width) && isSide(height) && ROTATIONS.includes(rotation as Rotation) && (crop === null || isCrop(crop));
}
