"use client";

import { useState, useSyncExternalStore } from "react";
import { FileWarning } from "lucide-react";
import { PageBar } from "@/components/tool/page-bar";
import type { PageState } from "@/components/tool/use-page-previews";
import { Button } from "@/components/ui/button";
import type { Size } from "@/lib/pdf/page-geometry";
import {
  layoutLabel,
  sideOnPage,
  type LabelGroup,
  type LabelLayout,
  type NumberFont,
  type NumberPlacement,
} from "@/lib/pdf/page-number-plan";

/** Arial and Times New Roman have the same letter widths as the fonts in the saved PDF. */
const FAMILIES: Record<NumberFont, string> = {
  Helvetica: 'Helvetica, Arial, "Liberation Sans", sans-serif',
  Times: 'Times, "Times New Roman", "Liberation Serif", serif',
  Courier: '"Courier New", Courier, "Liberation Mono", monospace',
};

/** Tailwind's "md" breakpoint: below it, the preview is above the settings and small. */
const PHONE = "(width < 48rem)";
/** The part of the page that a close-up shows: its width in points, and its height relative to that. */
const CLOSE_WIDTH = 400;
const CLOSE_RATIO = 0.56;

function watchPhone(onChange: () => void) {
  const query = window.matchMedia(PHONE);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

let ruler: CanvasRenderingContext2D | null = null;

/** A text's width at font size 1. Letter by letter, like in the saved PDF. */
function unitWidth(text: string, font: NumberFont): number {
  ruler ??= document.createElement("canvas").getContext("2d");
  if (!ruler) return text.length / 2;
  const context = ruler;
  context.font = `100px ${FAMILIES[font]}`;
  return [...text].reduce((sum, letter) => sum + context.measureText(letter).width, 0) / 100;
}

/** The edge of the page around the number, large enough to read on a phone. */
function closeUp(sheet: Size, index: number, placement: NumberPlacement, layout: LabelLayout | null): string {
  const needed = layout ? layout.box.width + 2 * placement.margin : 0;
  const width = Math.min(sheet.width, Math.max(CLOSE_WIDTH, needed));
  const height = Math.min(sheet.height, width * CLOSE_RATIO);
  const x = { left: 0, centre: (sheet.width - width) / 2, right: sheet.width - width }[sideOnPage(placement, index)];
  return `${x} ${placement.edge === "top" ? 0 : sheet.height - height} ${width} ${height}`;
}

interface PageNumbersPreviewProps {
  page: PageState | undefined;
  /** 0-based. */
  index: number;
  pageCount: number;
  onPage: (index: number) => void;
  placement: NumberPlacement;
  /** The number on this page and its look, or null if it gets none. */
  label: { text: string; group: LabelGroup } | null;
  /** Says what the page gets, e.g. 'Shows "3"'. */
  note: string;
}

/** One large page as it will be saved. On phones it starts as a close-up of the number. */
export function PageNumbersPreview({ page, index, pageCount, onPage, placement, label, note }: PageNumbersPreviewProps) {
  const isPhone = useSyncExternalStore(watchPhone, () => window.matchMedia(PHONE).matches, () => false);
  const [fullPage, setFullPage] = useState(false);
  const close = isPhone && !fullPage;

  function picture() {
    if (page?.status === "error") {
      return (
        <p className="flex flex-col items-center gap-2 text-center text-sm text-muted-foreground">
          <FileWarning className="size-6" aria-hidden="true" />
          This page can&apos;t be shown, but it can still get a number.
        </p>
      );
    }
    if (!page) return <div className="h-full w-1/2 animate-pulse rounded bg-muted-foreground/15" aria-hidden="true" />;
    // In points, like the settings and the saved PDF.
    const sheet = { width: page.width / page.scale, height: page.height / page.scale };
    const layout = label && layoutLabel(sheet, index, unitWidth(label.text, label.group.font), placement);
    return (
      <svg
        viewBox={close ? closeUp(sheet, index, placement, layout) : `0 0 ${sheet.width} ${sheet.height}`}
        className="size-full"
        role="img"
        aria-label={`Page ${index + 1}. ${note}`}
      >
        {/* The inner svg cuts off anything that sticks out of the page. */}
        <svg width={sheet.width} height={sheet.height}>
          <image href={page.url} width={sheet.width} height={sheet.height} />
          {label && layout && (
            <g data-testid="page-number">
              {label.group.background && <rect {...layout.box} fill="#ffffff" />}
              <text
                x={layout.x}
                y={layout.y}
                fontSize={layout.size}
                fontFamily={FAMILIES[label.group.font]}
                fill={label.group.color}
                style={{ fontKerning: "none", fontVariantLigatures: "none", whiteSpace: "pre" }}
              >
                {label.text}
              </text>
            </g>
          )}
        </svg>
      </svg>
    );
  }

  return (
    <div className="rounded-xl border bg-muted p-3 md:p-5">
      <div
        role="group"
        aria-label="Page preview"
        className={`flex items-center justify-center overflow-hidden md:h-150 ${close ? "aspect-[25/14] md:aspect-auto" : "h-72"}`}
      >
        {picture()}
      </div>
      <PageBar index={index} pageCount={pageCount} onPage={onPage} note={note}>
        <Button variant="outline" className="px-3 md:hidden" onClick={() => setFullPage(close)}>
          {close ? "Full page" : "Close-up"}
        </Button>
      </PageBar>
    </div>
  );
}
