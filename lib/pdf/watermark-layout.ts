// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Where a watermark goes on a page. Pure TypeScript: no DOM, React or pdf-lib. The preview and
 * the worker both use this, so the saved PDF matches what was shown.
 *
 * Sizes and positions are relative to the page, so one setting suits pages of different sizes.
 * "As shown" means after the page's own rotation, measured from the top-left corner with y down.
 */
import type { Rotation } from "./rotation";

export interface Size {
  width: number;
  height: number;
}

/** A rectangle in PDF coordinates: x and y are the bottom-left corner, y goes up. */
export interface Box extends Size {
  x: number;
  y: number;
}

export type WatermarkPosition =
  /** 0 to 8: a 3x3 grid, left to right, then top to bottom. */
  | { kind: "preset"; cell: number }
  /** The watermark's centre, as fractions of the page as shown. */
  | { kind: "free"; x: number; y: number }
  /** A staggered pattern over the whole page. */
  | { kind: "repeat" };

export interface WatermarkPlacement {
  /** Length of the watermark's longest side, relative to the page's shorter side. Above 0, at most 1. */
  scale: number;
  /** Degrees, anticlockwise. */
  angle: number;
  position: WatermarkPosition;
}

/** One watermark on a page as shown. */
export interface Stamp extends Size {
  /** Centre. */
  x: number;
  y: number;
}

/** Free space around a preset position, and between repeats, relative to the page's shorter side. */
const MARGIN = 0.05;
const REPEAT_GAP = 0.09;

/** Most repeats on one page. Very long pages get a wider pattern instead of more of them. */
export const MAX_STAMPS = 400;

export const clampFraction = (value: number): number => Math.min(1, Math.max(0, value));

const radians = (degrees: number) => (degrees * Math.PI) / 180;

/** Width and height of the upright box around a turned rectangle. */
function turnedBounds({ width, height }: Size, angle: number): Size {
  const cos = Math.abs(Math.cos(radians(angle)));
  const sin = Math.abs(Math.sin(radians(angle)));
  return { width: width * cos + height * sin, height: width * sin + height * cos };
}

/** Centre along one axis for a preset: near the start, in the middle, or near the end. */
function presetCentre(slot: number, page: number, mark: number, margin: number): number {
  if (slot === 1 || mark + 2 * margin > page) return page / 2;
  return slot === 0 ? margin + mark / 2 : page - margin - mark / 2;
}

/**
 * Every watermark on a page.
 * @param page The page's size as shown.
 * @param aspect The watermark picture's width divided by its height.
 */
export function placeStamps(page: Size, aspect: number, { scale, angle, position }: WatermarkPlacement): Stamp[] {
  const shorter = Math.min(page.width, page.height);
  const longest = shorter * scale;
  const mark: Size =
    aspect >= 1 ? { width: longest, height: longest / aspect } : { width: longest * aspect, height: longest };

  if (position.kind === "repeat") return repeatStamps(page, mark, angle, shorter * REPEAT_GAP);
  if (position.kind === "free") return [{ ...mark, x: position.x * page.width, y: position.y * page.height }];
  const bounds = turnedBounds(mark, angle);
  const margin = shorter * MARGIN;
  return [
    {
      ...mark,
      x: presetCentre(position.cell % 3, page.width, bounds.width, margin),
      y: presetCentre(Math.floor(position.cell / 3), page.height, bounds.height, margin),
    },
  ];
}

function repeatStamps(page: Size, mark: Size, angle: number, gap: number): Stamp[] {
  const bounds = turnedBounds(mark, angle);
  // Repeats whose centre is a little outside the page still show.
  const area: Size = { width: page.width + bounds.width, height: page.height + bounds.height };
  const step: Size = { width: mark.width + gap, height: mark.height + gap };
  const expected = (area.width * area.height) / (step.width * step.height);
  let widen = Math.max(1, Math.sqrt(expected / MAX_STAMPS));
  for (;;) {
    const centres = patternCentres(area, { width: step.width * widen, height: step.height * widen }, angle);
    if (centres.length <= MAX_STAMPS) {
      return centres.map(({ x, y }) => ({ ...mark, x: page.width / 2 + x, y: page.height / 2 + y }));
    }
    // The estimate can be a little low on narrow pages.
    widen *= 1.1;
  }
}

/** Points of a turned, staggered grid that fall inside an area, measured from its centre. */
function patternCentres(area: Size, step: Size, angle: number): { x: number; y: number }[] {
  const reach = Math.hypot(area.width, area.height) / 2;
  const columns = Math.ceil(reach / step.width) + 1;
  const rows = Math.ceil(reach / step.height) + 1;
  const cos = Math.cos(radians(angle));
  const sin = Math.sin(radians(angle));
  const centres: { x: number; y: number }[] = [];
  for (let row = -rows; row <= rows; row++) {
    // Every other row is shifted by half a step.
    const shift = row % 2 === 0 ? 0 : 0.5;
    for (let column = -columns; column <= columns; column++) {
      const along = (column + shift) * step.width;
      const across = row * step.height;
      const x = along * cos + across * sin;
      const y = across * cos - along * sin;
      if (Math.abs(x) < area.width / 2 && Math.abs(y) < area.height / 2) centres.push({ x, y });
    }
  }
  return centres;
}

/** The size of a page as shown, after its own rotation. */
export const shownSize = ({ width, height }: Size, rotation: Rotation): Size =>
  rotation % 180 === 0 ? { width, height } : { width: height, height: width };

/** A PDF transformation matrix: [a b c d e f]. */
export type Matrix = [number, number, number, number, number, number];

/**
 * The matrix that draws a 1x1 picture as the given stamp, in the page's own PDF coordinates.
 * @param box The visible part of the page.
 * @param rotation The page's own clockwise rotation.
 */
export function stampMatrix(stamp: Stamp, angle: number, box: Box, rotation: Rotation): Matrix {
  const [x, y] = toPdfPoint(stamp, box, rotation);
  // The page is turned clockwise when shown, so the stamp is turned back by the same amount.
  const cos = Math.cos(radians(angle + rotation));
  const sin = Math.sin(radians(angle + rotation));
  const { width, height } = stamp;
  return [
    width * cos,
    width * sin,
    -height * sin,
    height * cos,
    // From the centre to the picture's bottom-left corner.
    x - (width * cos - height * sin) / 2,
    y - (width * sin + height * cos) / 2,
  ];
}

function toPdfPoint({ x, y }: { x: number; y: number }, box: Box, rotation: Rotation): [number, number] {
  switch (rotation) {
    case 0:
      return [box.x + x, box.y + box.height - y];
    case 90:
      return [box.x + y, box.y + x];
    case 180:
      return [box.x + box.width - x, box.y + y];
    case 270:
      return [box.x + box.width - y, box.y + box.height - x];
  }
}

const isFiniteIn = (value: unknown, min: number, max: number): value is number =>
  typeof value === "number" && value >= min && value <= max;

function isPosition(value: unknown): value is WatermarkPosition {
  if (typeof value !== "object" || value === null) return false;
  const position = value as Record<string, unknown>;
  switch (position.kind) {
    case "preset":
      return Number.isInteger(position.cell) && isFiniteIn(position.cell, 0, 8);
    case "free":
      return isFiniteIn(position.x, 0, 1) && isFiniteIn(position.y, 0, 1);
    default:
      return position.kind === "repeat";
  }
}

export function isPlacement(value: unknown): value is WatermarkPlacement {
  if (typeof value !== "object" || value === null) return false;
  const { scale, angle, position } = value as Record<string, unknown>;
  return isFiniteIn(scale, 0.01, 1) && isFiniteIn(angle, -360, 360) && isPosition(position);
}

export const isOpacity = (value: unknown): value is number => isFiniteIn(value, 0.01, 1);
