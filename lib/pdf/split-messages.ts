/**
 * Messages between the page and the split Web Worker (workers/split.worker.ts).
 * Both sides validate what they receive (AGENTS.md > Security > Code rules).
 *
 * The only names that cross this boundary are the output names for the ZIP, which the worker
 * writes into the archive. Like the bytes, they stay inside the browser.
 */
import type { SplitFailure } from "./split";

export interface SplitRequest {
  type: "split";
  /** The source PDF. Transferred, not copied. */
  file: ArrayBuffer;
  /** 0-based page indices for each output. */
  groups: number[][];
  /** One name per output to also build a ZIP of all outputs, or null for no ZIP. */
  zipNames: string[] | null;
}

/** Failures the worker can report: the split's own, plus running out of memory or an unexpected error. */
export type WorkerSplitFailure = SplitFailure | "memory" | "unknown";

export type SplitResponse =
  | { type: "progress"; done: number; total: number }
  | { type: "done"; parts: ArrayBuffer[]; zip: ArrayBuffer | null; sourcePageCount: number }
  | { type: "error"; reason: WorkerSplitFailure };

const FAILURES: readonly WorkerSplitFailure[] = ["empty", "range", "encrypted", "invalid", "memory", "unknown"];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

const isCount = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 0;

export function isSplitRequest(data: unknown): data is SplitRequest {
  if (!isRecord(data) || data.type !== "split" || !(data.file instanceof ArrayBuffer)) return false;
  const { groups, zipNames } = data;
  if (!Array.isArray(groups) || !groups.every((g) => Array.isArray(g) && g.every(isCount))) return false;
  if (zipNames === null) return true;
  return (
    Array.isArray(zipNames) &&
    zipNames.length === groups.length &&
    zipNames.every((n) => typeof n === "string" && n.length > 0)
  );
}

export function isSplitResponse(data: unknown): data is SplitResponse {
  if (!isRecord(data)) return false;
  switch (data.type) {
    case "progress":
      return isCount(data.done) && isCount(data.total) && data.done <= data.total && data.total > 0;
    case "done":
      return (
        Array.isArray(data.parts) &&
        data.parts.every((p) => p instanceof ArrayBuffer) &&
        (data.zip === null || data.zip instanceof ArrayBuffer) &&
        isCount(data.sourcePageCount)
      );
    case "error":
      return FAILURES.includes(data.reason as WorkerSplitFailure);
    default:
      return false;
  }
}
