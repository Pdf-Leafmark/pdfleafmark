// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Messages between the page and the images-to-pdf Web Worker (workers/images-to-pdf.worker.ts).
 * Both sides validate what they receive (AGENTS.md > Security > Code rules). The worker reports an
 * image that fails by its position, and the page turns that into a message.
 */
import type { ImagesToPdfFailure } from "./images-to-pdf";
import { isImageShape, isLayout, type ImageShape, type Layout } from "./images-to-pdf-plan";
import { isCount, isProgress, isRecord } from "./message-guards";

export interface ImagesToPdfRequest {
  type: "images-to-pdf";
  /** Transferred, not copied. */
  images: (ImageShape & { file: ArrayBuffer })[];
  layout: Layout;
  small: boolean;
  /** Names of the PDFs inside the ZIP, or null for a single PDF. */
  names: string[] | null;
  maxPixels: number;
}

export type WorkerImagesToPdfFailure = ImagesToPdfFailure | "memory" | "unknown";

export type ImagesToPdfResponse =
  | { type: "progress"; done: number; total: number }
  /** The PDF or ZIP, in pieces that belong together. */
  | { type: "done"; pieces: ArrayBuffer[]; pageCount: number }
  | { type: "error"; reason: WorkerImagesToPdfFailure; imageIndex?: number };

const FAILURES: readonly unknown[] = ["empty", "invalid", "memory", "unknown"] satisfies WorkerImagesToPdfFailure[];

const isBuffer = (value: unknown) => value instanceof ArrayBuffer;

export function isImagesToPdfRequest(data: unknown): data is ImagesToPdfRequest {
  return (
    isRecord(data) &&
    data.type === "images-to-pdf" &&
    Array.isArray(data.images) &&
    data.images.every((image) => isImageShape(image) && isBuffer((image as { file?: unknown }).file)) &&
    isLayout(data.layout) &&
    typeof data.small === "boolean" &&
    (data.names === null || (Array.isArray(data.names) && data.names.every((name) => typeof name === "string"))) &&
    isCount(data.maxPixels) &&
    data.maxPixels > 0
  );
}

export function isImagesToPdfResponse(data: unknown): data is ImagesToPdfResponse {
  if (!isRecord(data)) return false;
  switch (data.type) {
    case "progress":
      return isProgress(data);
    case "done":
      return Array.isArray(data.pieces) && data.pieces.every(isBuffer) && isCount(data.pageCount);
    case "error":
      return FAILURES.includes(data.reason) && (data.imageIndex === undefined || isCount(data.imageIndex));
    default:
      return false;
  }
}
