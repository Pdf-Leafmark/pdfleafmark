// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Messages between the page and the compress Web Worker (workers/compress.worker.ts). Both sides
 * validate what they receive (AGENTS.md > Security > Code rules).
 */
import type { CompressFailure } from "./compress";
import type { CompressOptions } from "./compress-plan";
import { isCount, isProgress, isRecord } from "./message-guards";

export interface CompressRequest {
  type: "compress";
  /** Transferred, not copied. */
  file: ArrayBuffer;
  options: CompressOptions;
}

export interface ZipRequest {
  type: "zip";
  files: { name: string; file: ArrayBuffer }[];
}

export type WorkerCompressFailure =
  | CompressFailure
  /** qpdf itself could not be loaded, e.g. offline. */
  | "load"
  | "unknown";

export type CompressResponse =
  | { type: "progress"; done: number; total: number }
  /** `file` is null if it can't be made smaller. */
  | { type: "done"; file: ArrayBuffer | null; pageCount: number }
  | { type: "zipped"; file: ArrayBuffer }
  | { type: "error"; reason: WorkerCompressFailure };

const FAILURES: readonly unknown[] = [
  "encrypted",
  "invalid",
  "memory",
  "load",
  "unknown",
] satisfies WorkerCompressFailure[];

const isBetween = (value: unknown, min: number, max: number) =>
  typeof value === "number" && value >= min && value <= max;

const isImageSettings = (value: unknown) =>
  value === null ||
  (isRecord(value) && (value.dpi === null || isBetween(value.dpi, 1, 2400)) && isBetween(value.quality, 1, 100));

const isOptions = (value: unknown) =>
  isRecord(value) &&
  isImageSettings(value.images) &&
  (value.targetBytes === null || isCount(value.targetBytes)) &&
  typeof value.grayscale === "boolean" &&
  typeof value.removeMetadata === "boolean";

export function isCompressRequest(data: unknown): data is CompressRequest {
  return isRecord(data) && data.type === "compress" && data.file instanceof ArrayBuffer && isOptions(data.options);
}

export function isZipRequest(data: unknown): data is ZipRequest {
  return (
    isRecord(data) &&
    data.type === "zip" &&
    Array.isArray(data.files) &&
    data.files.every((entry) => isRecord(entry) && typeof entry.name === "string" && entry.file instanceof ArrayBuffer)
  );
}

export function isCompressResponse(data: unknown): data is CompressResponse {
  if (!isRecord(data)) return false;
  switch (data.type) {
    case "progress":
      return isProgress(data);
    case "done":
      return (data.file === null || data.file instanceof ArrayBuffer) && isCount(data.pageCount);
    case "zipped":
      return data.file instanceof ArrayBuffer;
    case "error":
      return FAILURES.includes(data.reason);
    default:
      return false;
  }
}
