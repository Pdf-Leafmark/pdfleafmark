import type { ReactNode } from "react";
import { FileWarning } from "lucide-react";
import type { PageState } from "@/components/tool/use-page-previews";
import type { Rotation } from "@/lib/pdf/rotation";
import { cn } from "@/lib/utils";

/** Static class names (CSP-safe, and visible to Tailwind's scanner) for a preview's extra rotation. */
const ROTATE_CLASS: Record<Rotation, string> = {
  0: "",
  90: "rotate-90",
  180: "rotate-180",
  270: "-rotate-90",
};

export const rotateClass = (rotation: Rotation) =>
  cn("transition-transform motion-reduce:transition-none", ROTATE_CLASS[rotation]);

/**
 * Square, fixed-size slot, so tiles do not jump when the preview arrives and a page turned on
 * its side still fits.
 * Presses go through it to the button around it: browsers drop a click when the pressed element
 * is replaced before the release, which happens when the preview arrives at that moment.
 */
export function ThumbSlot({ children }: { children: ReactNode }) {
  return (
    <div className="pointer-events-none flex aspect-square w-full items-center justify-center overflow-hidden rounded bg-muted">
      {children}
    </div>
  );
}

/** A page's preview, shown with its extra rotation. */
export function PageThumb({ state, rotation, label }: { state: PageState | undefined; rotation: Rotation; label: string }) {
  return (
    <ThumbSlot>
      {state?.status === "ready" ? (
        // A plain <img>: the source is a local blob: URL, which next/image cannot optimise anyway.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={state.url}
          width={state.width}
          height={state.height}
          alt={label}
          draggable={false}
          className={cn("size-auto max-h-full max-w-full bg-white object-contain shadow-xs ring-1 ring-border", rotateClass(rotation))}
        />
      ) : state?.status === "error" ? (
        <FileWarning className="size-6 text-muted-foreground" aria-label={`${label}: preview not available`} />
      ) : (
        <div className="size-full animate-pulse bg-muted-foreground/15" aria-hidden="true" />
      )}
    </ThumbSlot>
  );
}
