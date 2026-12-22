"use client";

import { RotateCwSquare } from "lucide-react";
import { IconTip } from "@/components/tool/icon-tip";
import { PageThumb } from "@/components/tool/page-thumb";
import type { PageState } from "@/components/tool/use-page-previews";
import { useVisiblePages } from "@/components/tool/use-visible-pages";
import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { Rotation } from "@/lib/pdf/rotation";
import { cn } from "@/lib/utils";

interface PageTurnerProps {
  /** Extra rotation of each page, in page order. */
  rotations: readonly Rotation[];
  pages: Readonly<Record<number, PageState>>;
  /** Asks for a page's preview once its tile is near the viewport. */
  onVisible: (index: number) => void;
  /** 0-based pages the Rotate left / Rotate right buttons apply to; these are outlined. */
  chosen: ReadonlySet<number>;
  /** Turns one page 90° clockwise. */
  onTurn: (index: number) => void;
}

/** Every page as it will be saved, each with its own turn button. */
export function PageTurner({ rotations, pages, onVisible, chosen, onTurn }: PageTurnerProps) {
  const listRef = useVisiblePages(rotations.length, onVisible);
  return (
    <TooltipProvider>
      <ol
        ref={listRef}
        aria-label="Pages"
        className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6"
      >
        {rotations.map((rotation, index) => (
          <li
            key={index}
            data-page-index={index}
            className={cn(
              "flex flex-col rounded-lg border-2 px-1.5 pt-1.5",
              chosen.has(index) ? "border-primary bg-primary/5" : "border-border bg-card",
            )}
          >
            <PageThumb state={pages[index]} rotation={rotation} label={`Page ${index + 1}`} />
            <div className="flex items-center justify-between pl-1.5">
              <p className="text-sm tabular-nums">
                {index + 1}
                {rotation !== 0 && <span className="font-medium text-primary"> · {rotation}°</span>}
              </p>
              <IconTip text="Rotate 90° clockwise">
                <Button variant="ghost" size="icon" aria-label={`Rotate page ${index + 1}`} onClick={() => onTurn(index)}>
                  <RotateCwSquare className="size-5" aria-hidden="true" />
                </Button>
              </IconTip>
            </div>
          </li>
        ))}
      </ol>
    </TooltipProvider>
  );
}
