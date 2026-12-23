// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Messages between the page and the watermark Web Worker (workers/watermark.worker.ts).
 * Both sides validate what they receive (AGENTS.md > Security > Code rules).
 */
import { isCount, isProgress, isRecord } from "./message-guards";
import type { WatermarkFailure, WatermarkSettings } from "./watermark";
import { isOpacity, isPlacement } from "./watermark-layout";

export interface WatermarkRequest extends WatermarkSettings {
  type: "watermark";
  /** The source PDF. Transferred, not copied. */
  file: ArrayBuffer;
  /** The watermark as a PNG. Transferred, not copied. */
  png: ArrayBuffer;
}

export type WorkerWatermarkFailure = WatermarkFailure | "memory" | "unknown";

export type WatermarkResponse =
  | { type: "progress"; done: number; total: number }
  | { type: "done"; file: ArrayBuffer; pageCount: number }
  | { type: "error"; reason: WorkerWatermarkFailure };

const FAILURES: readonly unknown[] = [
  "range",
  "image",
  "encrypted",
  "invalid",
  "memory",
  "unknown",
] satisfies WorkerWatermarkFailure[];

export function isWatermarkRequest(data: unknown): data is WatermarkRequest {
  if (!isRecord(data) || data.type !== "watermark") return false;
  const { file, png, placement, opacity, pages } = data;
  const hasFiles = file instanceof ArrayBuffer && png instanceof ArrayBuffer;
  return hasFiles && isPlacement(placement) && isOpacity(opacity) && Array.isArray(pages) && pages.every(isCount);
}

export function isWatermarkResponse(data: unknown): data is WatermarkResponse {
  if (!isRecord(data)) return false;
  if (data.type === "progress") return isProgress(data);
  if (data.type === "done") return data.file instanceof ArrayBuffer && isCount(data.pageCount);
  return data.type === "error" && FAILURES.includes(data.reason);
}
