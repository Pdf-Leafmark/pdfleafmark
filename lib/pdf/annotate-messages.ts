// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Messages between the page and the annotate Web Worker (workers/annotate.worker.ts).
 * Both sides validate what they receive (AGENTS.md > Security > Code rules).
 */
import type { AnnotateFailure } from "./annotate";
import { arePageAnnotations, type PageAnnotations } from "./annotations";
import { isCount, isProgress, isRecord } from "./message-guards";

export interface AnnotateRequest {
  type: "annotate";
  /** The source PDF. Transferred, not copied. */
  file: ArrayBuffer;
  /** PNGs that annotations refer to by index. Transferred, not copied. */
  pictures: ArrayBuffer[];
  pages: readonly PageAnnotations[];
}

export type WorkerAnnotateFailure = AnnotateFailure | "memory" | "unknown";

export type AnnotateResponse =
  | { type: "progress"; done: number; total: number }
  | { type: "done"; file: ArrayBuffer; pageCount: number }
  | { type: "error"; reason: WorkerAnnotateFailure };

const FAILURES: readonly unknown[] = [
  "range",
  "image",
  "encrypted",
  "invalid",
  "memory",
  "unknown",
] satisfies WorkerAnnotateFailure[];

export function isAnnotateRequest(data: unknown): data is AnnotateRequest {
  if (!isRecord(data) || data.type !== "annotate") return false;
  const { file, pictures, pages } = data;
  if (!(file instanceof ArrayBuffer) || !Array.isArray(pictures)) return false;
  return pictures.every((picture) => picture instanceof ArrayBuffer) && arePageAnnotations(pages, pictures.length);
}

export function isAnnotateResponse(data: unknown): data is AnnotateResponse {
  if (!isRecord(data)) return false;
  if (data.type === "progress") return isProgress(data);
  if (data.type === "done") return data.file instanceof ArrayBuffer && isCount(data.pageCount);
  return data.type === "error" && FAILURES.includes(data.reason);
}
