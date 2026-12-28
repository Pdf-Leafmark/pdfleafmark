// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Reads the text of a PDF's pages, in the browser only. Import with `await import(...)` so pdf.js
 * stays out of the initial page bundle.
 *
 * pdf.js parses the file in its own same-origin Web Worker (see pdf-thumbnail.ts), so the page
 * stays responsive. The file is opened separately from the previews: a run can then be cancelled,
 * or time out, and be tried again without reopening the document on screen.
 */
import type { ExtractedPage } from "@/lib/pdf/extract-text";
import { ThumbnailError, openPreview, type PdfPreview } from "./pdf-thumbnail";

export type ExtractFailure = "encrypted" | "invalid" | "memory" | "timeout" | "cancelled" | "unknown";

export class ExtractRunError extends Error {
  constructor(readonly reason: ExtractFailure) {
    super(`Could not extract text: ${reason}`);
    this.name = "ExtractRunError";
  }
}

export interface ExtractRun {
  /** One entry per requested page, in the requested order. Rejects with an ExtractRunError. */
  result: Promise<ExtractedPage[]>;
  cancel: () => void;
}

/** Reads the text of the given 0-based pages, one page at a time to keep memory low. */
export function runExtract(
  file: Blob,
  indices: readonly number[],
  { onProgress }: { onProgress?: (fraction: number) => void } = {},
): ExtractRun {
  let cancelled = false;
  let preview: PdfPreview | null = null;
  let rejectCancelled: (error: ExtractRunError) => void = () => {};
  const cancellation = new Promise<never>((_, reject) => {
    rejectCancelled = reject;
  });

  async function read(): Promise<ExtractedPage[]> {
    try {
      preview = await openPreview(file);
      const texts = new Map<number, string>(); // a page asked for twice is read once
      const pages: ExtractedPage[] = [];
      for (const index of indices) {
        if (cancelled) break;
        const text = texts.get(index) ?? (await preview.readText(index));
        texts.set(index, text);
        pages.push({ index, text });
        if (!cancelled) onProgress?.(pages.length / indices.length);
      }
      return pages;
    } catch (error) {
      throw new ExtractRunError(failureOf(error));
    } finally {
      preview?.destroy();
    }
  }

  return {
    result: Promise.race([read(), cancellation]),
    cancel: () => {
      cancelled = true;
      rejectCancelled(new ExtractRunError("cancelled"));
      preview?.destroy();
    },
  };
}

function failureOf(error: unknown): ExtractFailure {
  if (error instanceof ThumbnailError) {
    return error.reason === "password" || error.reason === "certificate" ? "encrypted" : error.reason;
  }
  return error instanceof RangeError ? "memory" : "unknown";
}
