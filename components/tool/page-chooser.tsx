"use client";

import { useCallback, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { PageGrid } from "@/components/tool/page-grid";
import type { PageState } from "@/components/tool/use-page-previews";
import { Button } from "@/components/ui/button";
import {
  pageRangeErrorMessage,
  parsePageRanges,
  rangeIndices,
  selectedPages,
  togglePage,
} from "@/lib/pdf/page-ranges";
import { cn } from "@/lib/utils";

const pagesText = (n: number) => `${n} ${n === 1 ? "page" : "pages"}`;

/**
 * Which pages of a PDF to work on: typed as ranges or picked from previews. No choice means every page.
 * @param announce Tells screen readers what changed.
 * @param everyPageText What happens to all pages when nothing is chosen, e.g. "All pages will be extracted."
 */
export function usePageChoice(pageCount: number, announce: (message: string) => void, everyPageText: string) {
  const [text, setText] = useState("");
  const everyPage = text.trim() === "";
  const parsed = useMemo(
    () => (pageCount > 0 && !everyPage ? parsePageRanges(text, pageCount) : null),
    [text, everyPage, pageCount],
  );
  const selection = useMemo(() => (parsed?.ok ? selectedPages(parsed.ranges) : new Set<number>()), [parsed]);
  const error = parsed && !parsed.ok ? pageRangeErrorMessage(parsed.error, pageCount) : null;

  // Taps can arrive faster than React re-renders, so toggles read the latest text from here.
  const latest = useRef(text);
  const change = useCallback((value: string) => {
    latest.current = value;
    setText(value);
  }, []);

  const toggle = useCallback(
    (index: number) => {
      const { text: next, added, count } = togglePage(latest.current, index, pageCount);
      change(next);
      announce(`Page ${index + 1} ${added ? "selected" : "unselected"}. ${pagesText(count)} selected.`);
    },
    [pageCount, change, announce],
  );

  return {
    text,
    selection,
    /** What is wrong with the typed pages, if anything. */
    error,
    change,
    toggle,
    selectAll: () => {
      change(pageCount > 1 ? `1-${pageCount}` : "1");
      announce(`All ${pagesText(pageCount)} selected.`);
    },
    clear: () => {
      change("");
      announce(`Selection cleared. ${everyPageText}`);
    },
    /** The chosen pages (0-based) in the order they were typed. */
    indices: () => (parsed?.ok ? parsed.ranges.flatMap(rangeIndices) : rangeIndices({ start: 0, end: pageCount - 1 })),
  };
}

interface PageChooserProps {
  choice: ReturnType<typeof usePageChoice>;
  pageCount: number;
  pages: Readonly<Record<number, PageState>>;
  /** Asks for a page's preview once its tile is near the viewport. */
  onVisible: (index: number) => void;
  /** A button at the end of the row with the text field. */
  action?: ReactNode;
  /** Shown between the text field and the previews. */
  children?: ReactNode;
  /** Changes the columns of the previews. */
  gridClassName?: string;
  /** Changes how the previews look. */
  pictureClassName?: string;
}

export function PageChooser({
  choice,
  pageCount,
  pages,
  onVisible,
  action,
  children,
  gridClassName,
  pictureClassName,
}: PageChooserProps) {
  const inputId = useId();
  const helpId = useId();
  const { text, error } = choice;
  return (
    <>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={inputId} className="font-medium">
          Pages
        </label>
        <div className="flex flex-wrap gap-2">
          <input
            id={inputId}
            type="text"
            autoComplete="off"
            spellCheck={false}
            value={text}
            onChange={(e) => choice.change(e.target.value)}
            placeholder="All pages, or for example 1-3, 5"
            aria-describedby={helpId}
            aria-invalid={error ? true : undefined}
            // text-base keeps iOS Safari from zooming in on focus.
            className={cn(
              "h-11 min-w-0 flex-1 basis-64 rounded-md border bg-background px-3 text-base focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none",
              error && "border-destructive",
            )}
          />
          <Button variant="ghost" onClick={choice.selectAll}>
            Select all
          </Button>
          <Button variant="ghost" onClick={choice.clear} disabled={text === ""}>
            Clear
          </Button>
          {action}
        </div>
        <p id={helpId} className={cn("text-sm", error ? "text-destructive" : "text-muted-foreground")}>
          {error ?? "Leave this empty for every page, type pages, or select them below."}
        </p>
      </div>
      {children}
      <PageGrid
        pageCount={pageCount}
        pages={pages}
        onVisible={onVisible}
        selected={choice.selection}
        onToggle={choice.toggle}
        className={gridClassName}
        pictureClassName={pictureClassName}
      />
    </>
  );
}
