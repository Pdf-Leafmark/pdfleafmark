// SPDX-License-Identifier: AGPL-3.0-only
/** What each compression level means, and the decisions around it. Pure: no DOM, React or pdf-lib. */
import type { CompressLevel } from "@/lib/analytics/events";
import { safeBaseName, uniqueNames } from "./split-plan";

export interface ImageSettings {
  /** Most pixels per inch an image keeps, or null to keep them all. */
  dpi: number | null;
  /** JPEG quality, 1 to 100. */
  quality: number;
}

export interface CompressOptions {
  /** Null leaves the images as they are. Ignored with a `targetBytes`. */
  images: ImageSettings | null;
  /** Largest size the result may have, or null for no limit. */
  targetBytes: number | null;
  grayscale: boolean;
  removeMetadata: boolean;
}

/** What the visitor chose. */
export interface CompressChoices {
  level: CompressLevel;
  custom: { dpi: number; quality: number };
  targetMb: number;
  grayscale: boolean;
  removeMetadata: boolean;
}

const RECOMMENDED: ImageSettings = { dpi: 150, quality: 70 };
const SMALLEST: ImageSettings = { dpi: 96, quality: 50 };
/** Making images grey means saving them again, so this keeps every pixel at a high quality. */
export const GREY_ONLY: ImageSettings = { dpi: null, quality: 90 };

/** Tried for a size limit, from best to smallest. */
export const LADDER: readonly ImageSettings[] = [
  { dpi: 220, quality: 80 },
  { dpi: 180, quality: 75 },
  RECOMMENDED,
  { dpi: 120, quality: 60 },
  SMALLEST,
  { dpi: 72, quality: 40 },
  { dpi: 50, quality: 30 },
];

/** Upload limits are usually decimal. A result that fits this also fits a limit of 1024 x 1024 bytes. */
export const BYTES_PER_TARGET_MB = 1_000_000;
export const MIN_TARGET_MB = 0.1;
export const MAX_TARGET_MB = 300;

/** Reads a typed size such as "2.5" or "2,5". Null if it is not a number in range. */
export function parseTargetMb(text: string): number | null {
  const typed = text.trim().replace(",", ".");
  if (!/^(\d+(\.\d*)?|\.\d+)$/.test(typed)) return null;
  const value = Number(typed);
  return value >= MIN_TARGET_MB && value <= MAX_TARGET_MB ? value : null;
}

export function compressOptions({ level, custom, targetMb, grayscale, removeMetadata }: CompressChoices): CompressOptions {
  const images = { light: null, recommended: RECOMMENDED, smallest: SMALLEST, custom, "target-size": null }[level];
  const targetBytes = level === "target-size" ? Math.round(targetMb * BYTES_PER_TARGET_MB) : null;
  return { images, targetBytes, grayscale, removeMetadata };
}

/** Largest canvas iOS Safari can draw on. A larger one comes out blank. */
const MAX_CANVAS_PIXELS = 16_777_216;

/**
 * The size to save an image at. It is compared with the long side of the page, so an image that
 * fills the page gets exactly `dpi`, and one that is shown smaller keeps more detail, never less.
 * @param pageSide Long side of the largest page that shows the image, in points (1/72 inch).
 */
export function imageSize(width: number, height: number, pageSide: number, dpi: number | null) {
  const limit = dpi === null ? Infinity : (pageSide / 72) * dpi;
  const scale = Math.min(1, limit / Math.max(width, height), Math.sqrt(MAX_CANVAS_PIXELS / (width * height)));
  return { width: Math.max(1, Math.floor(width * scale)), height: Math.max(1, Math.floor(height * scale)) };
}

/** False if the result is not at least 1% smaller, which is not worth a new file. */
export const isSmaller = (before: number, after: number) => after < before * 0.99;

/** e.g. 72 for a file that lost 72% of its size. Never 100. */
export const percentSaved = (before: number, after: number) =>
  Math.max(0, Math.min(99, Math.round((1 - after / before) * 100)));

/**
 * Finds the best step of the ladder whose result fits, in as few tries as possible. If none fits,
 * returns the result of the last step. Steps must go from the largest result to the smallest.
 */
export async function searchLadder<T>(
  steps: readonly ImageSettings[],
  attempt: (settings: ImageSettings, tries: number) => Promise<T>,
  fits: (result: T) => boolean,
): Promise<T> {
  let low = 0;
  let high = steps.length - 1;
  let best: T | undefined;
  for (let tries = 0; low <= high; tries++) {
    const middle = (low + high) >> 1;
    const result = await attempt(steps[middle], tries);
    if (fits(result)) {
      best = result;
      high = middle - 1;
    } else {
      low = middle + 1;
      if (low > steps.length - 1) return result;
    }
  }
  if (best === undefined) throw new Error("No steps to try");
  return best;
}

/** Most tries `searchLadder` needs for LADDER. */
export const MAX_TRIES = Math.ceil(Math.log2(LADDER.length + 1));

/** Download names for the results, all different, in the same order. */
export const compressedNames = (fileNames: readonly string[]): string[] =>
  uniqueNames(fileNames.map((name) => `${safeBaseName(name)}-compressed.pdf`));
