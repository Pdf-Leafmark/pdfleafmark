"use client";

import { useEffect, useRef, useState } from "react";
import type { ThumbnailFailure } from "@/lib/browser/pdf-thumbnail";

export type ThumbnailState =
  | { status: "loading" }
  | { status: "ready"; url: string; width: number; height: number; pageCount: number; encrypted: boolean }
  | { status: "error"; reason: ThumbnailFailure };

interface Item {
  id: string;
  file: Blob;
}

/**
 * Renders first-page thumbnails one file at a time (keeps memory low on phones), and owns
 * the blob: URLs: each is revoked when its file is removed or the tool unmounts.
 */
class ThumbnailQueue {
  #states = new Map<string, ThumbnailState>();
  #pending: Item[] = [];
  #current = new Set<string>();
  #running = false;
  #disposed = false;

  constructor(
    private readonly width: number,
    private readonly onChange: (states: Record<string, ThumbnailState>) => void,
  ) {}

  /** Call with the current list of files: new ones are queued, removed ones are freed. */
  sync(items: readonly Item[]) {
    this.#current = new Set(items.map((i) => i.id));
    for (const item of items) {
      if (!this.#states.has(item.id)) {
        this.#states.set(item.id, { status: "loading" });
        this.#pending.push(item);
      }
    }
    for (const [id, state] of this.#states) {
      if (!this.#current.has(id)) {
        if (state.status === "ready") URL.revokeObjectURL(state.url);
        this.#states.delete(id);
      }
    }
    this.#emit();
    void this.#pump();
  }

  dispose() {
    this.#disposed = true;
    for (const state of this.#states.values()) if (state.status === "ready") URL.revokeObjectURL(state.url);
    this.#states.clear();
    this.#pending = [];
  }

  async #pump() {
    if (this.#running) return;
    this.#running = true;
    try {
      // Loaded on first use only, so pdf.js stays out of the page's initial JavaScript.
      const { renderThumbnail, ThumbnailError } = await import("@/lib/browser/pdf-thumbnail");
      while (this.#pending.length > 0 && !this.#disposed) {
        const item = this.#pending.shift()!;
        if (!this.#current.has(item.id)) continue;
        let next: ThumbnailState;
        try {
          const t = await renderThumbnail(item.file, { width: this.width });
          if (this.#disposed || !this.#current.has(item.id)) {
            URL.revokeObjectURL(t.url);
            continue;
          }
          next = { status: "ready", ...t };
        } catch (error) {
          next = { status: "error", reason: error instanceof ThumbnailError ? error.reason : "invalid" };
        }
        if (this.#disposed || !this.#current.has(item.id)) continue;
        this.#states.set(item.id, next);
        this.#emit();
      }
    } catch {
      // pdf.js failed to load (e.g. offline before it was cached). Show the fallback icon.
      for (const item of this.#pending.splice(0)) this.#states.set(item.id, { status: "error", reason: "invalid" });
      this.#emit();
    } finally {
      this.#running = false;
    }
  }

  #emit() {
    if (!this.#disposed) this.onChange(Object.fromEntries(this.#states));
  }
}

/** First-page thumbnails for a list of selected PDFs, keyed by item id. */
export function useThumbnails(items: readonly Item[], width: number): Record<string, ThumbnailState> {
  const [states, setStates] = useState<Record<string, ThumbnailState>>({});
  const queue = useRef<ThumbnailQueue | null>(null);

  useEffect(() => {
    const q = new ThumbnailQueue(width, setStates);
    queue.current = q;
    return () => q.dispose();
  }, [width]);

  useEffect(() => {
    queue.current?.sync(items);
  }, [items]);

  return states;
}
