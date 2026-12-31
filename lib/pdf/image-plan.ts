// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Works out how large the images of a PDF's pages are and what they are called. Pure TypeScript,
 * used by both the settings (to show the size) and the conversion, so they always agree.
 */
import type { PageSize } from "./rotate-plan";
import { safeBaseName } from "./split-plan";

export type ImageFormat = "png" | "jpg";

/** Dots per inch of the ready-made choices. */
export const PRESET_DPI = { screen: 96, standard: 150, print: 300 } as const;
export type ResolutionPreset = keyof typeof PRESET_DPI | "custom";

export interface Resolution {
  /** Dots per inch, or the width of every image in pixels. */
  by: "dpi" | "width";
  value: number;
}

export const CUSTOM_RANGE = { dpi: { min: 36, max: 600 }, width: { min: 16, max: 8000 } } as const;

/** The visitor's choice, with the custom numbers as they were typed. */
export interface ResolutionChoice {
  preset: ResolutionPreset;
  by: Resolution["by"];
  dpi: string;
  width: string;
}

/** The chosen resolution, or null if the typed number can't be used. */
export function readResolution({ preset, by, ...typed }: ResolutionChoice): Resolution | null {
  if (preset !== "custom") return { by: "dpi", value: PRESET_DPI[preset] };
  const text = typed[by].trim();
  const value = /^\d{1,5}$/.test(text) ? Number(text) : 0;
  const { min, max } = CUSTOM_RANGE[by];
  return value >= min && value <= max ? { by, value } : null;
}

/** Most pixels in one image. Browsers refuse larger canvases, or run out of memory. */
export const MAX_PIXELS_COMPUTER = 100_000_000;
/** iPhones refuse canvases above 16.7 million pixels, and other phones have little memory too. */
export const MAX_PIXELS_PHONE = 16_700_000;
/** Longest side of an image. Firefox stops at 32,767. */
const MAX_SIDE = 32_000;

/** Pixels for each point of the page (1/72 inch). */
const scaleFor = ({ by, value }: Resolution, page: PageSize) => (by === "dpi" ? value / 72 : value / page.width);

const pixels = (points: number, scale: number) => Math.max(1, Math.round(points * scale));

export interface ImageSize {
  width: number;
  height: number;
  scale: number;
  /** True when the page was too large, so it gets fewer pixels than asked for. */
  reduced: boolean;
}

export function pageImageSize(page: PageSize, resolution: Resolution, maxPixels: number): ImageSize {
  const wanted = scaleFor(resolution, page);
  const limit = Math.min(Math.sqrt(maxPixels / (page.width * page.height)), MAX_SIDE / Math.max(page.width, page.height));
  const scale = Math.min(wanted, limit);
  return { width: pixels(page.width, scale), height: pixels(page.height, scale), scale, reduced: scale < wanted };
}

export interface LongImage {
  width: number;
  height: number;
  /** Where each page goes, from top to bottom. */
  parts: { top: number; width: number; height: number; scale: number }[];
  /** How many of the pages fit, counted from the first. */
  fits: number;
}

/** All pages below each other. They get the same width, which is that of the widest page. */
export function longImageSize(pages: readonly PageSize[], resolution: Resolution, maxPixels: number): LongImage {
  const width = Math.max(1, ...pages.map((page) => pixels(page.width, scaleFor(resolution, page))));
  let top = 0;
  let fits = 0;
  const parts = pages.map((page) => {
    const scale = width / page.width;
    const part = { top, width, height: pixels(page.height, scale), scale };
    top += part.height;
    if (width <= MAX_SIDE && top <= MAX_SIDE && width * top <= maxPixels) fits += 1;
    return part;
  });
  return { width, height: top, parts, fits };
}

/** One name per page, padded so that page-02 is sorted before page-10. */
export function imageNames(fileName: string, indices: readonly number[], pageCount: number, format: ImageFormat): string[] {
  const digits = String(pageCount).length;
  return indices.map((index) => `${safeBaseName(fileName)}-page-${String(index + 1).padStart(digits, "0")}.${format}`);
}

export const longImageName = (fileName: string, format: ImageFormat) => `${safeBaseName(fileName)}.${format}`;

export const imagesZipName = (fileName: string) => `${safeBaseName(fileName)}-images.zip`;
