// SPDX-License-Identifier: AGPL-3.0-only
/** Checks shared by the Web Worker message validators (AGENTS.md > Security > Code rules). */

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export const isCount = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 0;

/** `done` out of `total` steps. */
export const isProgress = (data: Record<string, unknown>): boolean =>
  isCount(data.done) && isCount(data.total) && data.done <= data.total && data.total > 0;
