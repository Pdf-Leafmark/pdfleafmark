import type { ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";

interface PageBarProps {
  /** 0-based. */
  index: number;
  pageCount: number;
  onPage: (index: number) => void;
  /** Shown under the page number. */
  note?: string | null;
  /** More buttons, after "Next page". */
  children?: ReactNode;
}

/** Previous and next buttons under a large page preview. */
export function PageBar({ index, pageCount, onPage, note, children }: PageBarProps) {
  return (
    <div className="mt-2 flex items-center justify-center gap-3 md:mt-4">
      <Button variant="outline" size="icon" aria-label="Previous page" onClick={() => onPage(index - 1)} disabled={index === 0}>
        <ChevronLeft aria-hidden="true" />
      </Button>
      <p className="min-w-0 text-center text-sm wrap-anywhere tabular-nums" role="status">
        Page {index + 1} of {pageCount}
        {note && <span className="block text-muted-foreground">{note}</span>}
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
      {children}
    </div>
  );
}
