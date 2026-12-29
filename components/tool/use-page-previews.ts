"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { PdfPreview, ThumbnailFailure } from "@/lib/browser/pdf-thumbnail";
import type { PageSize } from "@/lib/pdf/rotate-plan";
import type { MeasuredRun } from "@/lib/pdf/text-markup";

export type DocumentState =
  | { status: "loading" }
  | { status: "ready"; pageCount: number; encrypted: boolean; canCopy: boolean }
  | { status: "error"; reason: ThumbnailFailure };

export type PageState = { status: "ready"; url: string; width: number; height: number; scale: number } | { status: "error" };

/**
 * Opens one PDF with pdf.js and renders the pages that are asked for, one at a time (keeps
 * memory low on phones). Owns the blob: URLs: all are revoked when the file changes or the
 * tool unmounts.
 */
class PagePreviewQueue {
  #preview: PdfPreview | null = null;
  #pages = new Map<number, PageState>();
  #requested = new Set<number>();
  #pending: { index: number; hidden?: readonly string[] }[] = [];
  #running = false;
  #disposed = false;

  constructor(
    private readonly width: number,
    private readonly onDocument: (state: DocumentState) => void,
    private readonly onPages: (pages: Record<number, PageState>) => void,
  ) {}

  async open(file: Blob) {
    try {
      // Loaded on first use only, so pdf.js stays out of the page's initial JavaScript.
      const { openPreview, ThumbnailError } = await import("@/lib/browser/pdf-thumbnail");
      let preview: PdfPreview;
      try {
        preview = await openPreview(file);
      } catch (error) {
        if (!this.#disposed) {
          this.onDocument({ status: "error", reason: error instanceof ThumbnailError ? error.reason : "invalid" });
        }
        return;
      }
      if (this.#disposed) {
        preview.destroy();
        return;
      }
      this.#preview = preview;
      const { pageCount, encrypted, canCopy } = preview;
      this.onDocument({ status: "ready", pageCount, encrypted, canCopy });
      void this.#pump();
    } catch {
      // pdf.js failed to load (e.g. offline before it was cached).
      if (!this.#disposed) this.onDocument({ status: "error", reason: "invalid" });
    }
  }

  /** Asks for a page's preview (0-based), without the annotations in `hidden`. Repeated requests are ignored. */
  request(index: number, hidden?: readonly string[]) {
    if (this.#disposed || this.#requested.has(index)) return;
    this.#requested.add(index);
    this.#pending.push({ index, hidden });
    void this.#pump();
  }

  /** Every page's size as shown, or null if the document is closed or cannot be read. */
  async sizes(): Promise<(PageSize | null)[] | null> {
    try {
      const sizes = (await this.#preview?.pageSizes()) ?? null;
      return this.#disposed ? null : sizes;
    } catch {
      return null;
    }
  }

  /** Where a page's text is (0-based). Empty if there is none or it cannot be read. */
  async runs(index: number): Promise<MeasuredRun[]> {
    try {
      return (await this.#preview?.readRuns(index)) ?? [];
    } catch {
      return [];
    }
  }

  dispose() {
    this.#disposed = true;
    for (const page of this.#pages.values()) if (page.status === "ready") URL.revokeObjectURL(page.url);
    this.#pages.clear();
    this.#pending = [];
    this.#preview?.destroy();
    this.#preview = null;
  }

  async #pump() {
    if (this.#running || !this.#preview) return;
    this.#running = true;
    try {
      while (this.#pending.length > 0 && !this.#disposed && this.#preview) {
        const { index, hidden } = this.#pending.shift()!;
        let next: PageState;
        try {
          const rendered = await this.#preview.renderPage(index, this.width, hidden);
          if (this.#disposed) {
            URL.revokeObjectURL(rendered.url);
            return;
          }
          next = { status: "ready", ...rendered };
        } catch {
          next = { status: "error" };
        }
        if (this.#disposed) return;
        this.#pages.set(index, next);
        this.onPages(Object.fromEntries(this.#pages));
      }
    } finally {
      this.#running = false;
    }
  }
}

/** The opened document's state, the rendered page previews (by 0-based index), a way to ask for one, and ways to read all page sizes and a page's text positions. */
export function usePagePreviews(file: Blob | null, width: number) {
  const [doc, setDoc] = useState<DocumentState>({ status: "loading" });
  const [pages, setPages] = useState<Record<number, PageState>>({});
  const queue = useRef<PagePreviewQueue | null>(null);

  useEffect(() => {
    if (!file) return;
    const q = new PagePreviewQueue(width, setDoc, setPages);
    queue.current = q;
    void q.open(file);
    return () => {
      q.dispose();
      queue.current = null;
      setDoc({ status: "loading" });
      setPages({});
    };
  }, [file, width]);

  const request = useCallback(
    (index: number, hidden?: readonly string[]) => queue.current?.request(index, hidden),
    [],
  );

  const readSizes = useCallback(async () => (await queue.current?.sizes()) ?? null, []);

  const readRuns = useCallback(async (index: number) => (await queue.current?.runs(index)) ?? [], []);

  return { doc, pages, request, readSizes, readRuns };
}
