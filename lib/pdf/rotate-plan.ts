// SPDX-License-Identifier: AGPL-3.0-only
/**
 * What the rotate tool edits: one extra rotation per page, and which pages the next turn applies
 * to. Pure TypeScript: no DOM, React or pdf-lib. Pages are 0-based here, 1-based for users.
 */
import { normaliseRotation, type Rotation } from "./rotation";

export type TurnDirection = "left" | "right";

export type PagePick = "all" | "odd" | "even" | "portrait" | "landscape" | "custom";

export type PageShape = "portrait" | "landscape";

export interface PageSize {
  width: number;
  height: number;
}

/** No page turned yet. */
export const unturned = (pageCount: number): Rotation[] => Array.from({ length: pageCount }, () => 0 as const);

/** Turns the given pages by 90°. */
export function turnPages(
  rotations: readonly Rotation[],
  pages: ReadonlySet<number>,
  direction: TurnDirection,
): Rotation[] {
  const by = direction === "right" ? 90 : -90;
  return rotations.map((rotation, i) => (pages.has(i) ? normaliseRotation(rotation + by) : rotation));
}

/** How many pages end up turned. A page turned all the way round does not count. */
export const turnedCount = (rotations: readonly Rotation[]): number => rotations.filter((r) => r !== 0).length;

/** "All", "Odd" or "Even" pages, counting from 1 as users do. */
export function pagesByNumber(pick: "all" | "odd" | "even", pageCount: number): Set<number> {
  const pages = Array.from({ length: pageCount }, (_, i) => i);
  if (pick === "all") return new Set(pages);
  return new Set(pages.filter((i) => i % 2 === (pick === "odd" ? 0 : 1)));
}

/**
 * The pages that look portrait or landscape right now, including turns already made.
 * @param sizes Each page's size as shown before those turns, or null if it could not be read.
 * Square and unreadable pages are neither.
 */
export function pagesByShape(
  shape: PageShape,
  sizes: readonly (PageSize | null)[],
  rotations: readonly Rotation[],
): Set<number> {
  const pages = new Set<number>();
  sizes.forEach((size, i) => {
    if (!size || size.width === size.height) return;
    const onItsSide = (rotations[i] ?? 0) % 180 === 90;
    const isLandscape = size.width > size.height !== onItsSide;
    if (isLandscape === (shape === "landscape")) pages.add(i);
  });
  return pages;
}
