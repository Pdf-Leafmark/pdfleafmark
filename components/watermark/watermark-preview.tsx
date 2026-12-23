"use client";

import { useId, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { ChevronLeft, ChevronRight, FileWarning } from "lucide-react";
import type { PageState } from "@/components/tool/use-page-previews";
import { Button } from "@/components/ui/button";
import { clampFraction, placeStamps, type WatermarkPlacement } from "@/lib/pdf/watermark-layout";
import { cn } from "@/lib/utils";
import type { ShownPicture } from "./use-mark-pictures";

const ARROWS: Partial<Record<string, readonly [number, number]>> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};
/** How far an arrow key moves the watermark, as a fraction of the page. */
const STEP = 0.01;
const BIG_STEP = 0.05;

interface WatermarkPreviewProps {
  page: PageState | undefined;
  index: number;
  pageCount: number;
  onPage: (index: number) => void;
  /** Whether this page gets the watermark. */
  marked: boolean;
  /** Null while there is no watermark to show. */
  picture: ShownPicture | null;
  placement: WatermarkPlacement;
  opacity: number;
  /** The watermark's centre was moved to these fractions of the page. */
  onMove: (x: number, y: number) => void;
}

/** One large page as it will be saved. The watermark can be dragged or moved with the arrow keys. */
export function WatermarkPreview(props: WatermarkPreviewProps) {
  const { page, index, pageCount, onPage, marked, picture, placement, opacity, onMove } = props;
  const helpId = useId();
  const moveButton = useRef<HTMLButtonElement>(null);
  const size = page?.status === "ready" ? page : null;
  const stamps = size && picture && marked ? placeStamps(size, picture.aspect, placement) : [];
  const movable = placement.position.kind !== "repeat" && stamps.length === 1;

  function onKeyDown(event: KeyboardEvent) {
    const arrow = ARROWS[event.key];
    if (!arrow || !movable || !size) return;
    event.preventDefault(); // the page would scroll
    const step = event.shiftKey ? BIG_STEP : STEP;
    const [{ x, y }] = stamps;
    onMove(clampFraction(x / size.width + arrow[0] * step), clampFraction(y / size.height + arrow[1] * step));
  }

  return (
    <div className="rounded-xl border bg-muted p-3 md:p-5">
      <div
        role="group"
        aria-label="Watermark preview"
        className="relative flex h-72 items-center justify-center md:h-150"
      >
        {page?.status === "ready" ? (
          <svg viewBox={`0 0 ${page.width} ${page.height}`} className="size-full" role="img" aria-label={`Page ${index + 1}`}>
            {/* The inner svg cuts off anything that sticks out of the page. */}
            <svg width={page.width} height={page.height}>
              <image href={page.url} width={page.width} height={page.height} />
              <Stamps
                picture={picture}
                stamps={stamps}
                angle={placement.angle}
                opacity={opacity}
                page={page}
                onMove={movable ? onMove : undefined}
                onDrop={() => moveButton.current?.focus({ preventScroll: true })}
              />
            </svg>
          </svg>
        ) : page?.status === "error" ? (
          <p className="flex flex-col items-center gap-2 text-center text-sm text-muted-foreground">
            <FileWarning className="size-6" aria-hidden="true" />
            This page can&apos;t be shown, but it can still get the watermark.
          </p>
        ) : (
          <div className="h-full w-1/2 animate-pulse rounded bg-muted-foreground/15" aria-hidden="true" />
        )}
        {/* The keyboard's way to move the watermark. It lets the pointer through to the page below. */}
        {movable && (
          <button
            ref={moveButton}
            type="button"
            aria-label="Move watermark"
            aria-describedby={helpId}
            onKeyDown={onKeyDown}
            className="pointer-events-none absolute inset-0 rounded focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
          />
        )}
      </div>
      <p id={helpId} className="sr-only">
        {movable ? "Use the arrow keys to move the watermark. Hold Shift for bigger steps." : ""}
      </p>
      <div className="mt-2 flex items-center justify-center gap-3 md:mt-4">
        <Button variant="outline" size="icon" aria-label="Previous page" onClick={() => onPage(index - 1)} disabled={index === 0}>
          <ChevronLeft aria-hidden="true" />
        </Button>
        <p className="text-sm tabular-nums" role="status">
          Page {index + 1} of {pageCount}
          {!marked && <span className="block text-muted-foreground">Not marked</span>}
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
    </div>
  );
}

interface StampsProps {
  picture: ShownPicture | null;
  stamps: ReturnType<typeof placeStamps>;
  angle: number;
  opacity: number;
  page: { width: number; height: number };
  /** Missing when the watermark can't be moved. */
  onMove: ((x: number, y: number) => void) | undefined;
  /** A drag ended, so the arrow keys can take over. */
  onDrop: () => void;
}

function Stamps({ picture, stamps, angle, opacity, page, onMove, onDrop }: StampsProps) {
  // Where the pointer went down, relative to the watermark's centre, in page units.
  const grip = useRef<{ dx: number; dy: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  if (!picture) return null;

  /** The pointer's position on the page. */
  function pointOnPage(event: PointerEvent<SVGGElement>): DOMPoint | null {
    const toPage = event.currentTarget.ownerSVGElement?.getScreenCTM()?.inverse();
    return toPage ? new DOMPoint(event.clientX, event.clientY).matrixTransform(toPage) : null;
  }

  function onPointerDown(event: PointerEvent<SVGGElement>) {
    const point = pointOnPage(event);
    if (!onMove || !point || event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    grip.current = { dx: point.x - stamps[0].x, dy: point.y - stamps[0].y };
    setDragging(true);
  }

  function onPointerMove(event: PointerEvent<SVGGElement>) {
    const point = grip.current && pointOnPage(event);
    if (!grip.current || !point || !onMove) return;
    onMove(
      clampFraction((point.x - grip.current.dx) / page.width),
      clampFraction((point.y - grip.current.dy) / page.height),
    );
  }

  function stop() {
    grip.current = null;
    setDragging(false);
  }

  function onPointerUp() {
    if (grip.current) onDrop();
    stop();
  }

  return (
    <g
      data-testid="watermark"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={stop}
      className={cn("select-none", onMove && "touch-none", onMove && (dragging ? "cursor-grabbing" : "cursor-grab"))}
    >
      {stamps.map(({ x, y, width, height }, i) => (
        <g key={i} transform={`translate(${x} ${y}) rotate(${-angle})`}>
          <image href={picture.url} x={-width / 2} y={-height / 2} width={width} height={height} opacity={opacity} />
          {/* See-through, so the gaps between letters can be grabbed too. */}
          <rect
            x={-width / 2}
            y={-height / 2}
            width={width}
            height={height}
            fill="none"
            pointerEvents="all"
            className={cn(onMove && "touch-none")}
          />
        </g>
      ))}
    </g>
  );
}
