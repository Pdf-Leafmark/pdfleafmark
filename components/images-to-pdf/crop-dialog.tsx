"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { Button } from "@/components/ui/button";
import { FULL_CROP, finalSize, turnCrop, type Crop } from "@/lib/pdf/images-to-pdf-plan";
import { normaliseRotation } from "@/lib/pdf/rotation";
import { cn } from "@/lib/utils";
import { WholePicture } from "./picture";
import type { ReadyImage } from "./use-images";

type Edge = keyof Crop;

/** The edges that move with each handle. */
const HANDLES: readonly { label: string; edges: readonly Edge[]; cursor: string }[] = [
  { label: "Top left corner", edges: ["top", "left"], cursor: "cursor-nwse-resize" },
  { label: "Top edge", edges: ["top"], cursor: "cursor-ns-resize" },
  { label: "Top right corner", edges: ["top", "right"], cursor: "cursor-nesw-resize" },
  { label: "Right edge", edges: ["right"], cursor: "cursor-ew-resize" },
  { label: "Bottom right corner", edges: ["bottom", "right"], cursor: "cursor-nwse-resize" },
  { label: "Bottom edge", edges: ["bottom"], cursor: "cursor-ns-resize" },
  { label: "Bottom left corner", edges: ["bottom", "left"], cursor: "cursor-nesw-resize" },
  { label: "Left edge", edges: ["left"], cursor: "cursor-ew-resize" },
];

/** Smallest part that can be kept, as a fraction of each side. */
const MIN_PART = 0.05;

const KEYS: Partial<Record<string, readonly [number, number]>> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

const between = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Moves the given edges by a fraction of the image's sides. */
function moveEdges(crop: Crop, edges: readonly Edge[], dx: number, dy: number): Crop {
  const next = { ...crop };
  if (edges.includes("left")) next.left = between(crop.left + dx, 0, crop.right - MIN_PART);
  if (edges.includes("right")) next.right = between(crop.right + dx, crop.left + MIN_PART, 1);
  if (edges.includes("top")) next.top = between(crop.top + dy, 0, crop.bottom - MIN_PART);
  if (edges.includes("bottom")) next.bottom = between(crop.bottom + dy, crop.top + MIN_PART, 1);
  return next;
}

const isFull = ({ left, top, right, bottom }: Crop) => left === 0 && top === 0 && right === 1 && bottom === 1;

const percent = (fraction: number) => `${fraction * 100}%`;

interface CropDialogProps {
  image: ReadyImage;
  /** Null keeps the whole image. */
  onApply: (crop: Crop | null) => void;
  onClose: () => void;
}

/** Cuts off the edges of an image. It is shown the way it is turned now. */
export function CropDialog({ image, onApply, onClose }: CropDialogProps) {
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const { rotation } = image;
  const [crop, setCrop] = useState(() => turnCrop(image.crop ?? FULL_CROP, rotation));
  const drag = useRef<{ edges: readonly Edge[]; x: number; y: number; from: Crop } | null>(null);

  useEffect(() => {
    // The modal state keeps the focus inside and makes Escape close it.
    const node = dialog.current;
    node?.showModal();
    return () => node?.close();
  }, []);

  const whole = { ...image, crop: null };
  const shown = finalSize(whole);
  const { left, top, right, bottom } = crop;
  const kept = [shown.width * (right - left), shown.height * (bottom - top)].map((side) => Math.max(1, Math.round(side)));

  function startDrag(event: PointerEvent<HTMLElement>, edges: readonly Edge[]) {
    if (event.button !== 0 || !event.isPrimary) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { edges, x: event.clientX, y: event.clientY, from: crop };
  }

  function continueDrag(event: PointerEvent<HTMLElement>) {
    const box = stage.current?.getBoundingClientRect();
    if (!drag.current || !box || !event.isPrimary) return;
    const { edges, x, y, from } = drag.current;
    setCrop(moveEdges(from, edges, (event.clientX - x) / box.width, (event.clientY - y) / box.height));
  }

  function endDrag() {
    drag.current = null;
  }

  function nudge(event: KeyboardEvent, edges: readonly Edge[]) {
    const step = KEYS[event.key];
    if (!step) return;
    event.preventDefault();
    const size = event.shiftKey ? 0.1 : 0.01;
    setCrop(moveEdges(crop, edges, step[0] * size, step[1] * size));
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      onClose={(event) => {
        // In development, React runs the effect above twice, so a late close event can arrive after reopening.
        if (!event.currentTarget.open) onClose();
      }}
      className="m-auto max-h-[96dvh] w-[calc(100%-1.5rem)] max-w-2xl overflow-auto rounded-xl border bg-background p-4 text-foreground shadow-lg backdrop:bg-foreground/40 md:p-6"
    >
      <div className="flex flex-col gap-4">
        <div>
          <h2 id={titleId} className="text-lg font-semibold wrap-anywhere">
            Crop {image.file.name}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Drag the corners or edges, or use the arrow keys. What you cut off is not kept in the PDF.
          </p>
        </div>
        {/* Room around the image for the handles. */}
        <div className="flex justify-center rounded-lg bg-muted p-6">
          <div
            ref={stage}
            className="relative touch-none select-none"
            style={{ aspectRatio: `${shown.width} / ${shown.height}`, width: `min(100%, ${(55 * shown.width) / shown.height}dvh)` }}
          >
            <WholePicture image={whole} className="block size-full" />
            <div className="absolute inset-0 overflow-hidden">
              <div
                className="absolute border-2 border-white shadow-[0_0_0_100vmax_rgb(0_0_0/0.5)] outline outline-primary"
                style={{ left: percent(left), top: percent(top), width: percent(right - left), height: percent(bottom - top) }}
              />
            </div>
            {HANDLES.map(({ label, edges, cursor }) => {
              const middle = { x: (left + right) / 2, y: (top + bottom) / 2 };
              const x = edges.find((edge) => edge === "left" || edge === "right");
              const y = edges.find((edge) => edge === "top" || edge === "bottom");
              return (
                <button
                  key={label}
                  type="button"
                  aria-label={label}
                  onPointerDown={(event) => startDrag(event, edges)}
                  onPointerMove={continueDrag}
                  onPointerUp={endDrag}
                  onPointerCancel={endDrag}
                  onKeyDown={(event) => nudge(event, edges)}
                  style={{ left: percent(x ? crop[x] : middle.x), top: percent(y ? crop[y] : middle.y) }}
                  className={cn(
                    "absolute flex size-11 -translate-1/2 touch-none items-center justify-center rounded-md focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:outline-none",
                    cursor,
                  )}
                >
                  <span aria-hidden="true" className="size-4 rounded-sm border-2 border-primary bg-white" />
                </button>
              );
            })}
          </div>
        </div>
        <p role="status" className="text-center text-sm text-muted-foreground tabular-nums">
          Keeps {kept[0]} × {kept[1]} px
        </p>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button variant="link" className="mr-auto px-2" disabled={isFull(crop)} onClick={() => setCrop(FULL_CROP)}>
            Reset
          </Button>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => onApply(isFull(crop) ? null : turnCrop(crop, normaliseRotation(-rotation)))}>Apply crop</Button>
        </div>
      </div>
    </dialog>
  );
}
