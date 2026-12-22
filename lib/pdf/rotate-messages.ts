// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Messages between the page and the rotate Web Worker (workers/rotate.worker.ts).
 * Both sides validate what they receive (AGENTS.md > Security > Code rules).
 */
import { isCount, isProgress, isRecord } from "./message-guards";
import type { RotateFailure } from "./rotate";
import { isRotation, type Rotation } from "./rotation";

export interface RotateRequest {
  type: "rotate";
  /** The source PDF. Transferred, not copied. */
  file: ArrayBuffer;
  /** Extra clockwise rotation for each page. */
  rotations: Rotation[];
}

export type WorkerRotateFailure = RotateFailure | "memory" | "unknown";

export type RotateResponse =
  | { type: "progress"; done: number; total: number }
  | { type: "done"; file: ArrayBuffer; pageCount: number }
  | { type: "error"; reason: WorkerRotateFailure };

const FAILURES: readonly unknown[] = [
  "range",
  "encrypted",
  "invalid",
  "memory",
  "unknown",
] satisfies WorkerRotateFailure[];

export function isRotateRequest(data: unknown): data is RotateRequest {
  if (!isRecord(data) || data.type !== "rotate") return false;
  return data.file instanceof ArrayBuffer && Array.isArray(data.rotations) && data.rotations.every(isRotation);
}

export function isRotateResponse(data: unknown): data is RotateResponse {
  if (!isRecord(data)) return false;
  if (data.type === "progress") return isProgress(data);
  if (data.type === "done") return data.file instanceof ArrayBuffer && isCount(data.pageCount);
  return data.type === "error" && FAILURES.includes(data.reason);
}
