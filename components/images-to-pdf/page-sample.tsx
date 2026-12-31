"use client";

import { useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { PlannedPage } from "@/lib/pdf/images-to-pdf-plan";
import { Picture } from "./picture";
import type { ReadyImage } from "./use-images";

/** Shows what each page of the PDF will look like. */
export function PageSample({ pages, images }: { pages: readonly PlannedPage[]; images: readonly ReadyImage[] }) {
  const [chosen, setChosen] = useState(0);
  const index = Math.min(chosen, pages.length - 1);
  const page = pages[index];
  return (
    <div className="rounded-lg bg-muted p-3">
      <div className="flex h-48 items-center justify-center">
        {page ? (
          <svg
            role="img"
            aria-label={`Preview of page ${index + 1}`}
            viewBox={`0 0 ${page.width} ${page.height}`}
            className="size-full drop-shadow-sm"
          >
            <rect width={page.width} height={page.height} className="fill-white" />
            {page.images.map(({ index: at, x, y, width }) => (
              <Picture key={images[at].id} image={images[at]} x={x} y={y} width={width} />
            ))}
          </svg>
        ) : (
          <p className="text-sm text-muted-foreground">Opening your images</p>
        )}
      </div>
      <div className="mt-2 flex items-center justify-center gap-1">
        <Button variant="ghost" size="icon" aria-label="Previous page" disabled={index <= 0} onClick={() => setChosen(index - 1)}>
          <ChevronLeft aria-hidden="true" />
        </Button>
        <p className="text-sm tabular-nums" role="status">
          Page {Math.max(index, 0) + 1} of {Math.max(pages.length, 1)}
        </p>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Next page"
          disabled={index >= pages.length - 1}
          onClick={() => setChosen(index + 1)}
        >
          <ChevronRight aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}
