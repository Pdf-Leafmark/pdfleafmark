/**
 * Messages between the page and the merge Web Worker (workers/merge.worker.ts).
 * Both sides validate what they receive (AGENTS.md > Security > Code rules).
 *
 * Only bytes cross this boundary, never file names: the worker reports a failing file by its
 * position, and the page turns that into a message.
 */
import type { MergeFailure } from "./merge";

export interface MergeRequest {
  type: "merge";
  /** Input files in merge order. Transferred, not copied. */
  files: ArrayBuffer[];
}

/** Failures the worker can report: the merge's own, plus running out of memory or an unexpected error. */
export type WorkerMergeFailure = MergeFailure | "memory" | "unknown";

export type MergeResponse =
  | { type: "progress"; done: number; total: number }
  | { type: "done"; pdf: ArrayBuffer; pageCount: number }
  | { type: "error"; reason: WorkerMergeFailure; fileIndex?: number };

const FAILURES: readonly WorkerMergeFailure[] = ["empty", "encrypted", "invalid", "memory", "unknown"];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

const isCount = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 0;

export function isMergeRequest(data: unknown): data is MergeRequest {
  return (
    isRecord(data) &&
    data.type === "merge" &&
    Array.isArray(data.files) &&
    data.files.every((f) => f instanceof ArrayBuffer)
  );
}

export function isMergeResponse(data: unknown): data is MergeResponse {
  if (!isRecord(data)) return false;
  switch (data.type) {
    case "progress":
      return isCount(data.done) && isCount(data.total) && data.done <= data.total && data.total > 0;
    case "done":
      return data.pdf instanceof ArrayBuffer && isCount(data.pageCount);
    case "error":
      return (
        FAILURES.includes(data.reason as WorkerMergeFailure) &&
        (data.fileIndex === undefined || isCount(data.fileIndex))
      );
    default:
      return false;
  }
}
