// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Analytics events for the tools (AGENTS.md > Hard rules 4). Pure, no DOM, no provider code.
 *
 * Every value an event can carry comes from a fixed list below: tool slugs, actions, coarse
 * count buckets and failure categories. There is no free-text field, so a file name, page
 * text or anything else from a document cannot end up in analytics.
 *
 * Sending is done by lib/analytics/track.ts, the only file that knows which provider is used.
 */

/** Tools that report usage. Add a tool's slug here when its route goes live. */
export const TRACKED_TOOLS = [
  "merge-pdf",
  "split-pdf",
  "organize-pdf",
  "rotate-pdf",
  "watermark-pdf",
  "add-page-numbers",
  "annotate-pdf",
  "fill-pdf-form",
  "extract-text",
  "ocr-pdf",
  "pdf-to-images",
  "images-to-pdf",
  "remove-pdf-password",
  "compress-pdf",
] as const;
export type ToolSlug = (typeof TRACKED_TOOLS)[number];

export const TOOL_ACTIONS = ["started", "completed", "failed", "cancelled", "copied", "downloaded"] as const;
export type ToolAction = (typeof TOOL_ACTIONS)[number];

export const FILE_COUNT_BUCKETS = ["1", "2", "3-5", "6-10", "11+"] as const;
export type FileCountBucket = (typeof FILE_COUNT_BUCKETS)[number];

export const PAGE_COUNT_BUCKETS = ["1-10", "11-50", "51-200", "201+"] as const;
export type PageCountBucket = (typeof PAGE_COUNT_BUCKETS)[number];

/** Why a run failed, as a category. Never an error message: those can contain file names. */
export const FAILURE_REASONS = [
  "empty",
  "encrypted",
  "invalid",
  "memory",
  "worker",
  "timeout",
  "load",
  // The PDF was read, but the chosen pages hold no selectable text (usually scans), or OCR found none.
  "no-text",
  // The PDF was read, but it has no form fields to fill in.
  "no-fields",
  // The typed password did not open the PDF. Only that it happened, never the password.
  "wrong-password",
  // Images to PDF only: the browser can't open HEIC photos. Sent when they are added, before any run.
  "heic-unsupported",
  // Compress only: no file could be made smaller. Never how large the files are.
  "no-gain",
  "unknown",
] as const;
export type FailureReason = (typeof FAILURE_REASONS)[number];

/** What a watermark is made of. Never the text or the image itself. */
export const MARK_KINDS = ["text", "image"] as const;
export type MarkKind = (typeof MARK_KINDS)[number];

/** How strongly PDFs are compressed. Never the chosen quality, resolution or size limit. */
export const COMPRESS_LEVELS = ["light", "recommended", "smallest", "custom", "target-size"] as const;
export type CompressLevel = (typeof COMPRESS_LEVELS)[number];

/** Which types of annotation were added. Never what they say, how they look, where they are or how many. */
export const ANNOTATION_KINDS = [
  "highlight",
  "underline",
  "strikethrough",
  "text",
  "pen",
  "shape",
  "image",
  "note",
  "signature",
] as const;
export type AnnotationKind = (typeof ANNOTATION_KINDS)[number];

/** The only keys an event's data may have. */
export const EVENT_DATA_KEYS = ["tool", "files", "pages", "mark", "kinds", "level", "reason"] as const;

export interface ToolEventData {
  tool: ToolSlug;
  files?: FileCountBucket;
  pages?: PageCountBucket;
  mark?: MarkKind;
  /** Values from ANNOTATION_KINDS, in that order, joined with commas. */
  kinds?: string;
  level?: CompressLevel;
  reason?: FailureReason;
}

export interface ToolEvent {
  /** e.g. "merge-pdf-completed". At most 50 characters (Umami's limit). */
  name: string;
  data: ToolEventData;
}

/** Counts of 0 or less are reported as "1": a run always has at least one file. */
export function fileCountBucket(count: number): FileCountBucket {
  if (count <= 1) return "1";
  if (count === 2) return "2";
  if (count <= 5) return "3-5";
  if (count <= 10) return "6-10";
  return "11+";
}

export function pageCountBucket(count: number): PageCountBucket {
  if (count <= 10) return "1-10";
  if (count <= 50) return "11-50";
  if (count <= 200) return "51-200";
  return "201+";
}

/** Maps any failure code to a known category, so an unexpected value never reaches analytics. */
export function failureReason(reason: string): FailureReason {
  return (FAILURE_REASONS as readonly string[]).includes(reason) ? (reason as FailureReason) : "unknown";
}

export interface ToolEventCounts {
  /** Number of files: the input files for merge, compress and images-to-pdf, the output files for split. Not sent by the tools that take one file. */
  files?: number;
  /** Number of pages: in the result for merge and organize, in the source PDF for split, rotate, watermark, page numbers, annotate, extract-text, ocr and pdf-to-images. Remove-password sends it only once the file is unlocked. */
  pages?: number;
  /** Watermark only: whether it is text or an image. */
  mark?: MarkKind;
  /** Annotate only: the types of annotation in the PDF. Repeats and order do not matter. */
  kinds?: readonly AnnotationKind[];
  /** Compress only: the chosen level. */
  level?: CompressLevel;
  /** Failure code, for "failed" events. */
  reason?: string;
}

/** Builds an event from raw counts, turning them into buckets. */
export function toolEvent(tool: ToolSlug, action: ToolAction, counts: ToolEventCounts = {}): ToolEvent {
  const data: ToolEventData = { tool };
  if (counts.files !== undefined) data.files = fileCountBucket(counts.files);
  if (counts.pages !== undefined) data.pages = pageCountBucket(counts.pages);
  if (counts.mark !== undefined) data.mark = counts.mark;
  if (counts.kinds !== undefined) {
    const used = counts.kinds;
    data.kinds = ANNOTATION_KINDS.filter((kind) => used.includes(kind)).join(",");
  }
  if (counts.level !== undefined) data.level = counts.level;
  if (counts.reason !== undefined) data.reason = failureReason(counts.reason);
  return { name: `${tool}-${action}`, data };
}
