// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Messages between the page and the page number Web Worker (workers/page-numbers.worker.ts).
 * Both sides validate what they receive (AGENTS.md > Security > Code rules).
 */
import { isCount, isProgress, isRecord } from "./message-guards";
import { areLabelGroups, isNumberPlacement } from "./page-number-plan";
import type { PageNumbersFailure, PageNumbersSettings } from "./page-numbers";

export interface PageNumbersRequest extends PageNumbersSettings {
  type: "page-numbers";
  /** The source PDF. Transferred, not copied. */
  file: ArrayBuffer;
}

export type WorkerPageNumbersFailure = PageNumbersFailure | "memory" | "unknown";

export type PageNumbersResponse =
  | { type: "progress"; done: number; total: number }
  | { type: "done"; file: ArrayBuffer; pageCount: number }
  | { type: "error"; reason: WorkerPageNumbersFailure };

const FAILURES: readonly unknown[] = [
  "range",
  "encrypted",
  "invalid",
  "memory",
  "unknown",
] satisfies WorkerPageNumbersFailure[];

export function isPageNumbersRequest(data: unknown): data is PageNumbersRequest {
  if (!isRecord(data) || data.type !== "page-numbers") return false;
  return data.file instanceof ArrayBuffer && isNumberPlacement(data.placement) && areLabelGroups(data.groups);
}

export function isPageNumbersResponse(data: unknown): data is PageNumbersResponse {
  if (!isRecord(data)) return false;
  if (data.type === "progress") return isProgress(data);
  if (data.type === "done") return data.file instanceof ArrayBuffer && isCount(data.pageCount);
  return data.type === "error" && FAILURES.includes(data.reason);
}
