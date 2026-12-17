"use client";

import { useEffect, useRef, type ReactNode } from "react";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type Announcements,
  type DragEndEvent,
  type UniqueIdentifier,
} from "@dnd-kit/core";
import { SortableContext, rectSortingStrategy, sortableKeyboardCoordinates, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Check, Copy, Ellipsis, FileWarning, GripVertical, RotateCwSquare, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import type { PageState } from "@/components/tool/use-page-previews";
import type { Rotation } from "@/lib/pdf/organize";
import type { OrganizeItem } from "@/lib/pdf/organize-plan";
import { cn } from "@/lib/utils";

export type EditMode = "single" | "select";

/** "page 3", "page 3 (copy)" or "blank page": used inside sentences and button labels. */
export function itemName(item: OrganizeItem): string {
  if (item.kind === "blank") return "blank page";
  return `page ${item.source + 1}${item.copy ? " (copy)" : ""}`;
}

export const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** Static class names (CSP-safe, and visible to Tailwind's scanner) for the preview's extra rotation. */
const ROTATE_CLASS: Record<Rotation, string> = {
  0: "",
  90: "rotate-90",
  180: "rotate-180",
  270: "-rotate-90",
};

interface PageSorterProps {
  items: readonly OrganizeItem[];
  /** Rendered previews by 0-based source page. */
  pages: Readonly<Record<number, PageState>>;
  /** Asks for a source page's preview once a tile showing it is near the viewport. */
  onVisible: (source: number) => void;
  mode: EditMode;
  selected: ReadonlySet<string>;
  onToggle: (id: string) => void;
  onMove: (from: number, to: number) => void;
  onRotate: (id: string) => void;
  onDuplicate: (id: string) => void;
  onRemove: (id: string) => void;
  onInsertBlank: (index: number) => void;
}

/**
 * The pages of the document being organized, as a grid of tiles. Reorder by dragging a tile's
 * handle (mouse, touch, or keyboard: Space to pick up, arrows to move, Space to drop) or with
 * the Move items in its "More actions" menu.
 *
 * In single mode each tile has Rotate, Duplicate and Delete buttons. In select mode tapping a
 * tile selects it instead, and the tool shows bulk actions.
 */
export function PageSorter({ items, pages, onVisible, mode, selected, onToggle, onMove, ...actions }: PageSorterProps) {
  const listRef = useRef<HTMLOListElement>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  // Render previews lazily, as tiles come near the viewport. Re-run when tiles change; repeated
  // requests for the same page are ignored by the preview queue.
  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const tiles = list.querySelectorAll<HTMLElement>("[data-source]");
    if (typeof IntersectionObserver === "undefined") {
      tiles.forEach((tile) => onVisible(Number(tile.dataset.source)));
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          onVisible(Number((entry.target as HTMLElement).dataset.source));
          observer.unobserve(entry.target);
        }
      },
      { rootMargin: "300px" },
    );
    tiles.forEach((tile) => observer.observe(tile));
    return () => observer.disconnect();
  }, [items, onVisible]);

  const indexOf = (id: UniqueIdentifier) => items.findIndex((item) => item.id === id);
  const nameOf = (id: UniqueIdentifier) => {
    const item = items[indexOf(id)];
    return item ? capitalize(itemName(item)) : "Page";
  };

  // Screen-reader messages in plain words. The drop itself is announced by the tool.
  const announcements: Announcements = {
    onDragStart: ({ active }) => `Picked up ${nameOf(active.id)}, position ${indexOf(active.id) + 1} of ${items.length}.`,
    onDragOver: ({ active, over }) =>
      over ? `${nameOf(active.id)} is over position ${indexOf(over.id) + 1} of ${items.length}.` : undefined,
    onDragEnd: () => undefined,
    onDragCancel: ({ active }) => `Move cancelled. ${nameOf(active.id)} stays at position ${indexOf(active.id) + 1}.`,
  };

  function handleDragEnd({ active, over }: DragEndEvent) {
    if (!over || active.id === over.id) return;
    onMove(indexOf(active.id), indexOf(over.id));
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragEnd={handleDragEnd}
      accessibility={{
        announcements,
        screenReaderInstructions: {
          draggable:
            "To reorder, press Space to pick up the page, use the arrow keys to move it, then press Space to drop it, or Escape to cancel.",
        },
      }}
    >
      <SortableContext items={items.map((item) => item.id)} strategy={rectSortingStrategy}>
        <TooltipProvider>
          <ol
            ref={listRef}
            aria-label="Pages, in their new order"
            className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5"
          >
            {items.map((item, index) => (
              <SortableTile
                key={item.id}
                item={item}
                index={index}
                count={items.length}
                pages={pages}
                mode={mode}
                selected={mode === "select" && selected.has(item.id)}
                onToggle={onToggle}
                onMove={onMove}
                {...actions}
              />
            ))}
          </ol>
        </TooltipProvider>
      </SortableContext>
    </DndContext>
  );
}

function SortableTile({
  item,
  index,
  count,
  pages,
  mode,
  selected,
  onToggle,
  onMove,
  onRotate,
  onDuplicate,
  onRemove,
  onInsertBlank,
}: {
  item: OrganizeItem;
  index: number;
  count: number;
  pages: Readonly<Record<number, PageState>>;
  mode: EditMode;
  selected: boolean;
  onToggle: (id: string) => void;
  onMove: (from: number, to: number) => void;
  onRotate: (id: string) => void;
  onDuplicate: (id: string) => void;
  onRemove: (id: string) => void;
  onInsertBlank: (index: number) => void;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: item.id,
  });
  const name = itemName(item);
  const label = capitalize(name);
  const isFirst = index === 0;
  const isLast = index === count - 1;
  const caption = [
    item.kind === "blank" ? "Blank page" : `Page ${item.source + 1}`,
    item.kind === "page" && item.copy ? "copy" : null,
    item.rotation ? `${item.rotation}°` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const preview = <Thumb item={item} pages={pages} label={label} />;

  return (
    <li
      ref={setNodeRef}
      data-source={item.kind === "page" ? item.source : item.sizeOf}
      // Applied through the DOM style API after hydration, which CSP style-src 'self' allows.
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(
        "relative flex flex-col rounded-lg border-2 bg-card px-1 pb-1",
        selected ? "border-primary bg-primary/5" : "border-border",
        isDragging && "z-10 border-primary shadow-lg",
      )}
    >
      <div className="flex items-center justify-between">
        <IconTip text="Drag to reorder">
          <button
            ref={setActivatorNodeRef}
            type="button"
            {...attributes}
            {...listeners}
            aria-label={`Drag to reorder ${name}, position ${index + 1}`}
            // touch-none lets a finger drag the handle instead of scrolling the page.
            className="flex size-11 shrink-0 cursor-grab touch-none items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none active:cursor-grabbing"
          >
            <GripVertical className="size-5" aria-hidden="true" />
          </button>
        </IconTip>
        <span
          className="flex h-7 min-w-7 items-center justify-center rounded-full bg-primary px-1.5 text-sm font-semibold text-primary-foreground tabular-nums"
          aria-hidden="true"
        >
          {index + 1}
        </span>
        <DropdownMenu>
          <IconTip text="More actions">
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label={`More actions for ${name}, position ${index + 1}`}>
                <Ellipsis className="size-5" aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
          </IconTip>
          <DropdownMenuContent align="end">
            <DropdownMenuItem disabled={isFirst} onSelect={() => onMove(index, 0)}>
              Move to start
            </DropdownMenuItem>
            <DropdownMenuItem disabled={isFirst} onSelect={() => onMove(index, index - 1)}>
              Move left
            </DropdownMenuItem>
            <DropdownMenuItem disabled={isLast} onSelect={() => onMove(index, index + 1)}>
              Move right
            </DropdownMenuItem>
            <DropdownMenuItem disabled={isLast} onSelect={() => onMove(index, count - 1)}>
              Move to end
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => onInsertBlank(index + 1)}>Insert blank page after</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {mode === "select" ? (
        <button
          type="button"
          aria-pressed={selected}
          aria-label={`${label}, position ${index + 1}`}
          onClick={() => onToggle(item.id)}
          className="relative block w-full rounded focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
        >
          {preview}
          <span
            aria-hidden="true"
            className={cn(
              "absolute top-1.5 right-1.5 flex size-6 items-center justify-center rounded-full border-2",
              selected
                ? "border-primary bg-primary text-primary-foreground"
                : "border-muted-foreground/40 bg-background text-transparent",
            )}
          >
            <Check className="size-4" />
          </span>
        </button>
      ) : (
        preview
      )}

      <p className="mt-1 min-h-4 truncate text-center text-xs text-muted-foreground" aria-hidden="true">
        {caption}
      </p>

      {mode === "single" && (
        <div className="mt-1 flex justify-between border-t pt-1">
          <IconTip text="Rotate 90° clockwise">
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Rotate ${name}, position ${index + 1}`}
              onClick={() => onRotate(item.id)}
            >
              <RotateCwSquare className="size-5" aria-hidden="true" />
            </Button>
          </IconTip>
          <IconTip text="Duplicate page">
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Duplicate ${name}, position ${index + 1}`}
              onClick={() => onDuplicate(item.id)}
            >
              <Copy className="size-5" aria-hidden="true" />
            </Button>
          </IconTip>
          <IconTip text="Delete page">
            <Button
              variant="ghost"
              size="icon"
              className="text-muted-foreground hover:text-destructive"
              aria-label={`Delete ${name}, position ${index + 1}`}
              disabled={count === 1}
              onClick={() => onRemove(item.id)}
            >
              <Trash2 className="size-5" aria-hidden="true" />
            </Button>
          </IconTip>
        </div>
      )}
    </li>
  );
}

/**
 * A short visible hint for an icon-only button, on hover and keyboard focus. The button keeps its
 * own aria-label as its accessible name; the tooltip is extra help for sighted users.
 */
function IconTip({ text, children }: { text: string; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent>{text}</TooltipContent>
    </Tooltip>
  );
}

/**
 * Square, fixed-size slot, so tiles do not jump when the preview arrives and a page turned on
 * its side still fits.
 */
function Thumb({ item, pages, label }: { item: OrganizeItem; pages: Readonly<Record<number, PageState>>; label: string }) {
  const rotate = cn("transition-transform motion-reduce:transition-none", ROTATE_CLASS[item.rotation]);
  let content;
  if (item.kind === "blank") {
    const model = pages[item.sizeOf];
    const landscape = model?.status === "ready" && model.width > model.height;
    content = (
      <div
        role="img"
        aria-label={label}
        className={cn("border bg-white shadow-xs", landscape ? "aspect-[4/3] w-[85%]" : "aspect-[3/4] h-[85%]", rotate)}
      />
    );
  } else {
    const state = pages[item.source];
    content =
      state?.status === "ready" ? (
        // A plain <img>: the source is a local blob: URL, which next/image cannot optimise anyway.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={state.url}
          width={state.width}
          height={state.height}
          alt={label}
          draggable={false}
          className={cn("max-h-full max-w-full bg-white object-contain shadow-xs ring-1 ring-border", rotate)}
        />
      ) : state?.status === "error" ? (
        <FileWarning className="size-6 text-muted-foreground" aria-label={`${label}: preview not available`} />
      ) : (
        <div className="size-full animate-pulse bg-muted-foreground/15" aria-hidden="true" />
      );
  }
  return (
    <div className="flex aspect-square w-full items-center justify-center overflow-hidden rounded bg-muted">{content}</div>
  );
}
