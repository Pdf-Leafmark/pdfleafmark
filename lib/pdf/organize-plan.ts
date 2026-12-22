// SPDX-License-Identifier: AGPL-3.0-only
/**
 * The page list the organize tool edits: which pages, in which order, how they are rotated, and
 * where blank pages go. Pure TypeScript with no DOM or React code. Every operation returns a new
 * list, so the tool can keep earlier lists for Undo.
 *
 * Operations take a set of item ids, so the per-page buttons and the bulk actions in select mode
 * share the same code.
 */
import { moveItem } from "@/lib/files";
import type { OrganizePage } from "./organize";
import type { Rotation } from "./rotation";

interface ItemBase {
  /** Stable id for React keys and drag-and-drop. Unique within a list. */
  id: string;
  /** Extra clockwise rotation, added to the page's own rotation when saving. */
  rotation: Rotation;
}

export interface PageItem extends ItemBase {
  kind: "page";
  /** 0-based page index in the source PDF. */
  source: number;
  /** True for a page added with Duplicate. */
  copy: boolean;
}

export interface BlankItem extends ItemBase {
  kind: "blank";
  /** 0-based source page whose size (and own rotation) the blank page copies. */
  sizeOf: number;
}

export type OrganizeItem = PageItem | BlankItem;

export type IdSet = ReadonlySet<string>;

/** The source PDF's pages in their original order, unrotated. */
export function initialItems(pageCount: number): OrganizeItem[] {
  return Array.from({ length: pageCount }, (_, i) => ({
    id: `p${i}`,
    kind: "page",
    source: i,
    rotation: 0,
    copy: false,
  }));
}

/** True when saving would give back the original pages in their original order. */
export function isUnchanged(items: readonly OrganizeItem[], pageCount: number): boolean {
  return (
    items.length === pageCount &&
    items.every((item, i) => item.kind === "page" && item.source === i && item.rotation === 0)
  );
}

/** Moves the item at `from` to `to`. Out-of-range moves return an unchanged copy. */
export function moveItems(items: readonly OrganizeItem[], from: number, to: number): OrganizeItem[] {
  return moveItem(items, from, to);
}

const turn = (rotation: Rotation): Rotation => ((rotation + 90) % 360) as Rotation;

/** Rotates the given items 90° clockwise. */
export function rotateItems(items: readonly OrganizeItem[], ids: IdSet): OrganizeItem[] {
  return items.map((item) => (ids.has(item.id) ? { ...item, rotation: turn(item.rotation) } : item));
}

/** Puts a copy right after each given item. `newId` gives each copy its id. */
export function duplicateItems(items: readonly OrganizeItem[], ids: IdSet, newId: () => string): OrganizeItem[] {
  return items.flatMap((item) => {
    if (!ids.has(item.id)) return [item];
    const copy: OrganizeItem = item.kind === "page" ? { ...item, id: newId(), copy: true } : { ...item, id: newId() };
    return [item, copy];
  });
}

/** A PDF needs at least one page, so items can be removed only if at least one would remain. */
export function canRemove(items: readonly OrganizeItem[], ids: IdSet): boolean {
  return ids.size > 0 && items.some((item) => !ids.has(item.id));
}

/** Removes the given items. Returns the list unchanged if that would remove every page. */
export function removeItems(items: readonly OrganizeItem[], ids: IdSet): OrganizeItem[] {
  if (!canRemove(items, ids)) return [...items];
  return items.filter((item) => !ids.has(item.id));
}

/** The source page an item takes its size from. */
const sizeSource = (item: OrganizeItem): number => (item.kind === "page" ? item.source : item.sizeOf);

/**
 * Inserts a blank page at `index` (0 = first, `items.length` = last). It takes the size of the
 * page before it, or of the page after it when it is first.
 */
export function insertBlank(items: readonly OrganizeItem[], index: number, newId: () => string): OrganizeItem[] {
  const at = Math.max(0, Math.min(items.length, index));
  const neighbour = items[at - 1] ?? items[at];
  const blank: OrganizeItem = {
    id: newId(),
    kind: "blank",
    sizeOf: neighbour ? sizeSource(neighbour) : 0,
    rotation: neighbour?.rotation ?? 0,
  };
  return [...items.slice(0, at), blank, ...items.slice(at)];
}

/** The instructions sent to the worker, without the UI-only fields. */
export function toOrganizePages(items: readonly OrganizeItem[]): OrganizePage[] {
  return items.map((item) =>
    item.kind === "page"
      ? { kind: "page", source: item.source, rotate: item.rotation }
      : { kind: "blank", sizeOf: item.sizeOf, rotate: item.rotation },
  );
}

/** Adds `entry` to an undo stack, keeping only the newest `limit` entries. */
export function pushHistory<T>(past: readonly T[], entry: T, limit = 50): T[] {
  const next = [...past, entry];
  return next.length > limit ? next.slice(next.length - limit) : next;
}
