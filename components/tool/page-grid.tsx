"use client";

import { useEffect, useRef } from "react";
import { Check, FileWarning } from "lucide-react";
import { cn } from "@/lib/utils";
import type { PageState } from "@/components/tool/use-page-previews";

interface PageGridProps {
  pageCount: number;
  pages: Readonly<Record<number, PageState>>;
  /** Asks for a page's preview once its tile is near the viewport. */
  onVisible: (index: number) => void;
  /** 0-based pages that are selected. */
  selected: ReadonlySet<number>;
  /** Toggles a page. Without it the grid only shows the pages. */
  onToggle?: (index: number) => void;
}

/**
 * Previews of every page. Pages render lazily as they scroll into view. When `onToggle` is
 * given, each page is a toggle button (click, tap, or Space/Enter on the keyboard).
 */
export function PageGrid({ pageCount, pages, onVisible, selected, onToggle }: PageGridProps) {
  const listRef = useRef<HTMLOListElement>(null);

  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const tiles = list.querySelectorAll<HTMLElement>("[data-page-index]");
    if (typeof IntersectionObserver === "undefined") {
      tiles.forEach((tile) => onVisible(Number(tile.dataset.pageIndex)));
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          onVisible(Number((entry.target as HTMLElement).dataset.pageIndex));
          observer.unobserve(entry.target);
        }
      },
      { rootMargin: "300px" },
    );
    tiles.forEach((tile) => observer.observe(tile));
    return () => observer.disconnect();
  }, [pageCount, onVisible]);

  return (
    <ol ref={listRef} aria-label="Page previews" className="grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-6">
      {Array.from({ length: pageCount }, (_, index) => {
        const isSelected = selected.has(index);
        const preview = <PagePreview state={pages[index]} label={onToggle ? "" : `Page ${index + 1}`} />;
        return (
          <li key={index} data-page-index={index}>
            {onToggle ? (
              <button
                type="button"
                aria-pressed={isSelected}
                aria-label={`Page ${index + 1}`}
                onClick={() => onToggle(index)}
                className={cn(
                  "group relative flex w-full flex-col items-center gap-1 rounded-lg border-2 p-1.5 transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none",
                  isSelected ? "border-primary bg-primary/5" : "border-transparent hover:border-border",
                )}
              >
                {preview}
                <span className="text-xs text-muted-foreground tabular-nums" aria-hidden="true">
                  {index + 1}
                </span>
                <span
                  aria-hidden="true"
                  className={cn(
                    "absolute top-2.5 right-2.5 flex size-6 items-center justify-center rounded-full border-2",
                    isSelected
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-muted-foreground/40 bg-background text-transparent",
                  )}
                >
                  <Check className="size-4" />
                </span>
              </button>
            ) : (
              <div className="flex flex-col items-center gap-1 p-1.5">
                {preview}
                <span className="text-xs text-muted-foreground tabular-nums" aria-hidden="true">
                  {index + 1}
                </span>
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** Fixed-size slot, so tiles do not jump when the preview arrives. */
function PagePreview({ state, label }: { state: PageState | undefined; label: string }) {
  return (
    <div className="flex aspect-[3/4] w-full items-center justify-center overflow-hidden rounded border bg-muted">
      {state?.status === "ready" ? (
        // A plain <img>: the source is a local blob: URL, which next/image cannot optimise anyway.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={state.url}
          width={state.width}
          height={state.height}
          alt={label}
          draggable={false}
          className="max-h-full max-w-full bg-white object-contain"
        />
      ) : state?.status === "error" ? (
        <FileWarning className="size-6 text-muted-foreground" aria-hidden="true" />
      ) : (
        <div className="size-full animate-pulse bg-muted-foreground/15" aria-hidden="true" />
      )}
    </div>
  );
}
