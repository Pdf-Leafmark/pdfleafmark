// SPDX-License-Identifier: AGPL-3.0-only
/**
 * A value with undo and redo: the annotations of a page editor, or the answers in a form. Pure
 * TypeScript, used as a React reducer. Values are never changed in place.
 *
 * Changes that arrive in many small steps (dragging, typing, a slider) are "live": they show at
 * once, and "settle" turns all of them into one undo step.
 */

export interface History<T> {
  past: readonly T[];
  value: T;
  future: readonly T[];
  /** What the value was before the live changes, or null when there are none. */
  before: { value: T } | null;
}

export type HistoryAction<T> =
  /** One finished change. */
  | { type: "change"; change: (value: T) => T }
  | { type: "live"; change: (value: T) => T }
  | { type: "settle" }
  /** Corrects measurements (a font arrived). Not something to undo. */
  | { type: "adjust"; change: (value: T) => T }
  /** Drops the live changes. */
  | { type: "abandon" }
  | { type: "undo" }
  | { type: "redo" }
  /** Starts again with a new value and nothing to undo. */
  | { type: "reset"; value: T };

export const newHistory = <T>(value: T): History<T> => ({ past: [], value, future: [], before: null });

const MAX_STEPS = 200;

function settle<T>(history: History<T>): History<T> {
  const { past, value, before } = history;
  if (before === null) return history;
  if (before.value === value) return { ...history, before: null };
  return { past: [...past, before.value].slice(-MAX_STEPS), value, future: [], before: null };
}

export function historyReducer<T>(history: History<T>, action: HistoryAction<T>): History<T> {
  switch (action.type) {
    case "live":
      return { ...history, value: action.change(history.value), before: history.before ?? { value: history.value } };
    case "change": {
      const settled = settle(history);
      return settle({ ...settled, value: action.change(settled.value), before: { value: settled.value } });
    }
    case "adjust":
      return { ...history, value: action.change(history.value) };
    case "settle":
      return settle(history);
    case "abandon":
      return history.before === null ? history : { ...history, value: history.before.value, before: null };
    case "undo": {
      const { past, value, future } = settle(history);
      if (past.length === 0) return settle(history);
      return { past: past.slice(0, -1), value: past[past.length - 1], future: [value, ...future], before: null };
    }
    case "redo": {
      const { past, value, future } = settle(history);
      if (future.length === 0) return settle(history);
      return { past: [...past, value], value: future[0], future: future.slice(1), before: null };
    }
    case "reset":
      return newHistory(action.value);
  }
}

export const canUndo = <T>({ past, value, before }: History<T>): boolean =>
  past.length > 0 || (before !== null && before.value !== value);
export const canRedo = <T>({ future, value, before }: History<T>): boolean =>
  future.length > 0 && (before === null || before.value === value);
