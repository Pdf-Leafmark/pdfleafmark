// SPDX-License-Identifier: AGPL-3.0-only
/**
 * The page editor's annotations with undo and redo. Pure TypeScript, used as a React reducer.
 *
 * Changes that arrive in many small steps (dragging, typing, a slider) are "live": they show at
 * once, and "settle" turns all of them into one undo step.
 */
import type { Item } from "./items";

export type Items = readonly Item[];

export interface History {
  past: readonly Items[];
  items: Items;
  future: readonly Items[];
  /** What the items were before the live changes, or null when there are none. */
  before: Items | null;
}

type Change = (items: Items) => Items;

export type HistoryAction =
  /** One finished change. */
  | { type: "change"; change: Change }
  | { type: "live"; change: Change }
  | { type: "settle" }
  /** Corrects measurements (a font arrived). Not something to undo. */
  | { type: "adjust"; change: Change }
  /** Drops the live changes. */
  | { type: "abandon" }
  | { type: "undo" }
  | { type: "redo" }
  | { type: "clear" };

export const EMPTY_HISTORY: History = { past: [], items: [], future: [], before: null };

const MAX_STEPS = 200;

function settle(history: History): History {
  const { past, items, before } = history;
  if (before === null) return history;
  if (before === items) return { ...history, before: null };
  return { past: [...past, before].slice(-MAX_STEPS), items, future: [], before: null };
}

export function historyReducer(history: History, action: HistoryAction): History {
  switch (action.type) {
    case "live":
      return { ...history, items: action.change(history.items), before: history.before ?? history.items };
    case "change": {
      const settled = settle(history);
      return settle({ ...settled, items: action.change(settled.items), before: settled.items });
    }
    case "adjust":
      return { ...history, items: action.change(history.items) };
    case "settle":
      return settle(history);
    case "abandon":
      return history.before === null ? history : { ...history, items: history.before, before: null };
    case "undo": {
      const { past, items, future } = settle(history);
      const last = past.at(-1);
      return last ? { past: past.slice(0, -1), items: last, future: [items, ...future], before: null } : settle(history);
    }
    case "redo": {
      const { past, items, future } = settle(history);
      const [next, ...rest] = future;
      return next ? { past: [...past, items], items: next, future: rest, before: null } : settle(history);
    }
    case "clear":
      return EMPTY_HISTORY;
  }
}

export const canUndo = ({ past, items, before }: History): boolean => past.length > 0 || (before !== null && before !== items);
export const canRedo = ({ future, items, before }: History): boolean => future.length > 0 && (before === null || before === items);
