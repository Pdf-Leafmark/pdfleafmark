// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Messages between the page and the OCR Web Worker (workers/ocr.worker.ts), which adds the text to
 * the PDF. Both sides validate what they receive (AGENTS.md > Security > Code rules).
 */
import type { OcrLine, OcrPage, OcrWord } from "@/lib/ocr/page-words";
import { isCount, isProgress, isRecord } from "./message-guards";
import type { OcrLayerFailure } from "./ocr-layer";

export interface OcrRequest {
  type: "ocr";
  /** The source PDF. Transferred, not copied. */
  file: ArrayBuffer;
  pages: OcrPage[];
}

export type WorkerOcrFailure = OcrLayerFailure | "memory" | "unknown";

export type OcrResponse =
  | { type: "progress"; done: number; total: number }
  | { type: "done"; file: ArrayBuffer; pageCount: number }
  | { type: "error"; reason: WorkerOcrFailure };

const FAILURES: readonly unknown[] = ["range", "encrypted", "invalid", "memory", "unknown"] satisfies WorkerOcrFailure[];

const areNumbers = (...values: unknown[]) => values.every((value) => Number.isFinite(value));

const isWord = (value: unknown): value is OcrWord =>
  isRecord(value) && typeof value.text === "string" && value.text !== "" && areNumbers(value.left, value.right, value.bottom);

const isLine = (value: unknown): value is OcrLine =>
  isRecord(value) && areNumbers(value.height) && Array.isArray(value.words) && value.words.every(isWord);

const isPage = (value: unknown): value is OcrPage =>
  isRecord(value) &&
  isCount(value.index) &&
  areNumbers(value.width, value.height, value.angle) &&
  Number(value.width) > 0 &&
  Number(value.height) > 0 &&
  Array.isArray(value.lines) &&
  value.lines.every(isLine);

export function isOcrRequest(data: unknown): data is OcrRequest {
  if (!isRecord(data) || data.type !== "ocr") return false;
  return data.file instanceof ArrayBuffer && Array.isArray(data.pages) && data.pages.every(isPage);
}

export function isOcrResponse(data: unknown): data is OcrResponse {
  if (!isRecord(data)) return false;
  if (data.type === "progress") return isProgress(data);
  if (data.type === "done") return data.file instanceof ArrayBuffer && isCount(data.pageCount);
  return data.type === "error" && FAILURES.includes(data.reason);
}
