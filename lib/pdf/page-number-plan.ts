// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Which number goes on which page, and where. Pure TypeScript: no DOM, React or pdf-lib. The
 * preview and the worker both use this, so the saved PDF matches what was shown.
 *
 * Lengths are in points. "As shown" means after the page's own rotation, measured from the
 * top-left corner with y down.
 */
import { fitsBuiltInFont } from "../form/win-ansi";
import { isRecord } from "./message-guards";
import type { Size } from "./page-geometry";
import { pageRangeErrorMessage, parsePageRanges, selectedPages } from "./page-ranges";

export const NUMBER_STYLES = ["decimal", "roman-lower", "roman-upper", "letters-lower", "letters-upper"] as const;
export type NumberStyle = (typeof NUMBER_STYLES)[number];

/** Fonts that every PDF app has built in, so nothing has to be added to the file. */
export const NUMBER_FONTS = ["Helvetica", "Times", "Courier"] as const;
export type NumberFont = (typeof NUMBER_FONTS)[number];

/** What is written around the number. "custom" uses the visitor's own text. */
export const FORMATS = {
  number: "{n}",
  page: "Page {n}",
  of: "{n} of {total}",
  "page-of": "Page {n} of {total}",
} as const;
export type NumberFormat = keyof typeof FORMATS | "custom";

export const MAX_START = 9999;
export const MAX_CUSTOM_LENGTH = 80;
/** Longest text on a page: custom text in which every "{n}" became a long Roman number. */
const MAX_LABEL_LENGTH = 1000;

const ROMAN: readonly (readonly [number, string])[] = [
  [1000, "m"], [900, "cm"], [500, "d"], [400, "cd"], [100, "c"], [90, "xc"],
  [50, "l"], [40, "xl"], [10, "x"], [9, "ix"], [5, "v"], [4, "iv"], [1, "i"],
];

/** Roman numbers only go up to 3999; larger ones are written with digits. */
function roman(value: number): string {
  if (value > 3999) return String(value);
  let rest = value;
  let text = "";
  for (const [worth, letters] of ROMAN) {
    while (rest >= worth) {
      text += letters;
      rest -= worth;
    }
  }
  return text;
}

/** a to z, then aa, ab and so on. */
function letters(value: number): string {
  let text = "";
  for (let rest = value; rest > 0; rest = Math.floor((rest - 1) / 26)) {
    text = String.fromCharCode(97 + ((rest - 1) % 26)) + text;
  }
  return text;
}

/** @param value A whole number of at least 1. */
export function formatNumber(value: number, style: NumberStyle): string {
  switch (style) {
    case "decimal":
      return String(value);
    case "roman-lower":
      return roman(value);
    case "roman-upper":
      return roman(value).toUpperCase();
    case "letters-lower":
      return letters(value);
    case "letters-upper":
      return letters(value).toUpperCase();
  }
}

/** Replaces "{n}" and "{total}" in a format or custom text. */
export function fillTemplate(template: string, n: number, total: number, style: NumberStyle): string {
  return template.replace(/\{(n|total)\}/g, (_, name) => formatNumber(name === "n" ? n : total, style));
}

/** One part of the document with its own numbering, as typed by the visitor. */
export interface NumberSection {
  /** Such as "2-4". */
  pages: string;
  style: NumberStyle;
  /** The number on the section's first page. */
  start: string;
  format: NumberFormat;
  /** Used when the format is "custom". */
  custom: string;
  font: NumberFont;
  /** "#rrggbb" */
  color: string;
  /** A white box behind the number. */
  background: boolean;
}

export interface SectionErrors {
  pages?: string;
  start?: string;
  custom?: string;
}

/** Pages that get a number with the same look. */
export interface LabelGroup {
  font: NumberFont;
  color: string;
  background: boolean;
  /** `page` is 0-based. */
  labels: { page: number; text: string }[];
}

export interface NumberPlan {
  /** One for each section. Empty for a section that has errors. */
  groups: LabelGroup[];
  /** One for each section. */
  errors: SectionErrors[];
}

export const templateOf = ({ format, custom }: NumberSection): string => (format === "custom" ? custom : FORMATS[format]);

/** The start number, or null if it can't be used. */
export function parseStart(text: string): number | null {
  const value = /^\s*\d+\s*$/.test(text) ? Number(text) : 0;
  return value >= 1 && value <= MAX_START ? value : null;
}

function customError(section: NumberSection): string | undefined {
  if (section.format !== "custom") return undefined;
  if (!section.custom.includes("{n}")) return "Add {n} where the page number should go.";
  return fitsBuiltInFont(section.custom) ? undefined : "Only Western letters can be used here. Remove the other letters.";
}

/**
 * The text for every numbered page.
 *
 * A section's start number goes on its first page and goes up by one with every page of the
 * document, so pages that are left out in between still count. The total is the section's last
 * number, so it always matches what is on the pages.
 */
export function planNumbers(sections: readonly NumberSection[], pageCount: number): NumberPlan {
  /** Which section has a page, by 0-based page. */
  const owners = new Map<number, number>();
  const plan: NumberPlan = { groups: [], errors: [] };
  sections.forEach((section, index) => {
    const errors: SectionErrors = {};
    const parsed = parsePageRanges(section.pages, pageCount);
    const pages = parsed.ok ? [...selectedPages(parsed.ranges)].sort((a, b) => a - b) : [];
    if (parsed.ok) {
      const taken = pages.find((page) => owners.has(page));
      if (taken === undefined) for (const page of pages) owners.set(page, index);
      else errors.pages = `Page ${taken + 1} is already in section ${owners.get(taken)! + 1}. Change one of them.`;
    } else {
      errors.pages = pageRangeErrorMessage(parsed.error, pageCount);
    }
    const start = parseStart(section.start);
    if (start === null) errors.start = `Use a whole number from 1 to ${MAX_START}.`;
    const custom = customError(section);
    if (custom) errors.custom = custom;

    const { font, color, background, style } = section;
    const labels: LabelGroup["labels"] = [];
    if (start !== null && !errors.pages && !errors.custom) {
      const numberOn = (page: number) => start + page - pages[0];
      const total = numberOn(pages[pages.length - 1]);
      const template = templateOf(section);
      for (const page of pages) labels.push({ page, text: fillTemplate(template, numberOn(page), total, style) });
    }
    plan.groups.push({ font, color, background, labels });
    plan.errors.push(errors);
  });
  return plan;
}

export type Side = "left" | "centre" | "right";

/** Where the numbers go: the same on every page. */
export interface NumberPlacement {
  edge: "top" | "bottom";
  side: Side;
  /** Swaps left and right on even pages, for double-sided printing. */
  mirror: boolean;
  /** Font size. */
  size: number;
  /** Space between the number and the edges of the page. */
  margin: number;
}

/** Heights above and below the line that the letters stand on, relative to the font size. */
const ASCENT = 0.72;
const DESCENT = 0.21;
/** Space around the letters in the white box, relative to the font size. */
const PADDING = 0.3;

/** @param page 0-based. */
export function sideOnPage({ side, mirror }: NumberPlacement, page: number): Side {
  if (!mirror || side === "centre" || page % 2 === 0) return side;
  return side === "left" ? "right" : "left";
}

export interface LabelLayout {
  /** Font size: smaller than asked for if the text would not fit on the page. */
  size: number;
  /** Left end of the line that the letters stand on. */
  x: number;
  y: number;
  /** The white box, from its top-left corner. */
  box: Size & { x: number; y: number };
}

/**
 * Where a number goes on a page.
 * @param sheet The page's size as shown.
 * @param page 0-based.
 * @param unitWidth The text's width at font size 1.
 */
export function layoutLabel(sheet: Size, page: number, unitWidth: number, placement: NumberPlacement): LabelLayout {
  // Very small pages would otherwise have no room left.
  const margin = Math.min(placement.margin, sheet.width / 4, sheet.height / 4);
  const size = Math.min(
    placement.size,
    (sheet.width - 2 * margin) / Math.max(unitWidth, 0.01),
    (sheet.height - 2 * margin) / (ASCENT + DESCENT),
  );
  const width = unitWidth * size;
  const x = { left: margin, centre: (sheet.width - width) / 2, right: sheet.width - margin - width }[
    sideOnPage(placement, page)
  ];
  const y = placement.edge === "top" ? margin + ASCENT * size : sheet.height - margin;
  const padding = PADDING * size;
  return {
    size,
    x,
    y,
    box: {
      x: x - padding,
      y: y - ASCENT * size - padding,
      width: width + 2 * padding,
      height: (ASCENT + DESCENT) * size + 2 * padding,
    },
  };
}

const isBetween = (value: unknown, min: number, max: number): boolean =>
  typeof value === "number" && value >= min && value <= max;

export function isNumberPlacement(value: unknown): value is NumberPlacement {
  if (!isRecord(value)) return false;
  const { edge, side, mirror, size, margin } = value;
  return (
    (edge === "top" || edge === "bottom") &&
    (side === "left" || side === "centre" || side === "right") &&
    typeof mirror === "boolean" &&
    isBetween(size, 1, 200) &&
    isBetween(margin, 0, 500)
  );
}

function isLabel(value: unknown): boolean {
  if (!isRecord(value)) return false;
  const { page, text } = value;
  const isText = typeof text === "string" && text !== "" && text.length <= MAX_LABEL_LENGTH && fitsBuiltInFont(text);
  return isText && Number.isInteger(page) && (page as number) >= 0;
}

function isLabelGroup(value: unknown): boolean {
  if (!isRecord(value)) return false;
  const { font, color, background, labels } = value;
  return (
    (NUMBER_FONTS as readonly unknown[]).includes(font) &&
    typeof color === "string" &&
    /^#[0-9a-f]{6}$/.test(color) &&
    typeof background === "boolean" &&
    Array.isArray(labels) &&
    labels.every(isLabel)
  );
}

export const areLabelGroups = (value: unknown): value is LabelGroup[] => Array.isArray(value) && value.every(isLabelGroup);
