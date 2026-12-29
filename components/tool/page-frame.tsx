"use client";

import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { ChevronLeft, ChevronRight, FileWarning, Scan, ZoomIn, ZoomOut } from "lucide-react";
import type { PageState } from "@/components/tool/use-page-previews";
import { Button } from "@/components/ui/button";
import type { Size } from "@/lib/pdf/page-geometry";
import { cn } from "@/lib/utils";

export type ReadyPage = Extract<PageState, { status: "ready" }>;

const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3] as const;
const MAX_ZOOM = 4;

/** The page's area. On computers it fills the window, with room for the buttons under it. */
export const VIEW = "h-[52vh] md:h-[calc(100dvh-8rem)] md:min-h-80";

/** How tall a page gets at 100%, in rem. Wider pages reach the sides first. */
const FULL_HEIGHT = 80;

/** The size of a page on the screen. At 100% it is as wide as its area, up to a readable height. */
export const sheetStyle = ({ width, height }: Size, zoom: number): CSSProperties => ({
  width: `calc(${zoom} * min(100%, ${(FULL_HEIGHT * width) / height}rem))`,
  aspectRatio: `${width} / ${height}`,
});

interface PageFrameProps {
  page: PageState | undefined;
  index: number;
  pageCount: number;
  onPage: (index: number) => void;
  /** Shown in place of a page that cannot be rendered. */
  unavailable: string;
  /** The zoom to open with. */
  startZoom?: number;
  /** Draws the page. Its scrolling element needs `data-page-view`, with the sheet as its first child. */
  children: (page: ReadyPage, zoom: number, onZoom: (zoom: number) => void) => ReactNode;
}

/** One page at a time, with page and zoom controls under it. Shared by the annotate and fill tools. */
export function PageFrame({ page, index, pageCount, onPage, unavailable, startZoom = 1, children }: PageFrameProps) {
  const [zoom, setZoom] = useState(startZoom);
  const smaller = ZOOMS.findLast((z) => z < zoom - 0.01);
  const larger = ZOOMS.find((z) => z > zoom + 0.01);
  /** The zoom that shows the whole page, while it is in use. */
  const [fitted, setFitted] = useState<number | null>(null);
  const frame = useRef<HTMLDivElement>(null);

  function changeZoom(next: number) {
    setFitted(null);
    setZoom(Math.min(Math.max(next, ZOOMS[0]), MAX_ZOOM));
  }

  function toggleFit() {
    if (fitted !== null) {
      changeZoom(1);
      return;
    }
    const view = frame.current?.querySelector<HTMLElement>("[data-page-view]");
    const sheet = view?.firstElementChild;
    if (!view || !sheet) return;
    // A little less than the full height, so that rounding never leaves a scrollbar.
    const next = Math.min((zoom * (view.clientHeight - 1)) / sheet.getBoundingClientRect().height, 1);
    setFitted(next);
    setZoom(next);
  }

  return (
    <div ref={frame} className="rounded-xl border bg-muted p-2 md:p-4">
      {page?.status === "ready" ? (
        children(page, zoom, changeZoom)
      ) : (
        <div className={cn("flex items-center justify-center", VIEW)}>
          {page?.status === "error" ? (
            <p className="flex flex-col items-center gap-2 text-center text-sm text-muted-foreground">
              <FileWarning className="size-6" aria-hidden="true" />
              {unavailable}
            </p>
          ) : (
            <div className="h-full w-1/2 animate-pulse rounded bg-muted-foreground/15" aria-hidden="true" />
          )}
        </div>
      )}
      <div className="mt-2 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 md:mt-4">
        <div className="flex items-center gap-2">
          <Button variant="outline" size="icon" aria-label="Previous page" onClick={() => onPage(index - 1)} disabled={index === 0}>
            <ChevronLeft aria-hidden="true" />
          </Button>
          <p className="text-sm tabular-nums" role="status">
            Page {index + 1} of {pageCount}
          </p>
          <Button
            variant="outline"
            size="icon"
            aria-label="Next page"
            onClick={() => onPage(index + 1)}
            disabled={index === pageCount - 1}
          >
            <ChevronRight aria-hidden="true" />
          </Button>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="icon" aria-label="Zoom out" onClick={() => smaller && changeZoom(smaller)} disabled={!smaller}>
            <ZoomOut aria-hidden="true" />
          </Button>
          <p className="w-12 text-center text-sm tabular-nums">{Math.round(zoom * 100)}%</p>
          <Button variant="outline" size="icon" aria-label="Zoom in" onClick={() => larger && changeZoom(larger)} disabled={!larger}>
            <ZoomIn aria-hidden="true" />
          </Button>
          <Button
            variant="outline"
            aria-pressed={fitted !== null}
            onClick={toggleFit}
            disabled={page?.status !== "ready"}
            className={cn("px-3", fitted !== null && "border-primary bg-primary/5")}
          >
            <Scan aria-hidden="true" />
            Fit page
          </Button>
        </div>
      </div>
    </div>
  );
}

/** The width of an element on the screen, in CSS pixels. */
export function useShownWidth(element: RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const node = element.current;
    if (!node) return;
    const observer = new ResizeObserver(() => setWidth(node.clientWidth));
    observer.observe(node);
    return () => observer.disconnect();
  }, [element]);
  return width;
}

/** Keeps looking at the same spot when the zoom changes. */
export function useKeepMiddle(
  scroller: RefObject<HTMLElement | null>,
  sheet: RefObject<HTMLElement | null>,
  zoom: number,
) {
  const shown = useRef(zoom);
  useLayoutEffect(() => {
    const view = scroller.current;
    if (!view || !sheet.current || shown.current === zoom) return;
    const factor = zoom / shown.current;
    shown.current = zoom;
    // A page that is narrower than its area has space on both sides, which does not grow with it.
    const width = sheet.current.offsetWidth;
    const space = (pageWidth: number) => Math.max(0, (view.clientWidth - pageWidth) / 2);
    view.scrollTo({
      left: (view.scrollLeft + view.clientWidth / 2 - space(width / factor)) * factor + space(width) - view.clientWidth / 2,
      top: (view.scrollTop + view.clientHeight / 2) * factor - view.clientHeight / 2,
      behavior: "instant",
    });
  }, [scroller, sheet, zoom]);
}
