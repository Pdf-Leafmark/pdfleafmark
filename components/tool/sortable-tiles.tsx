"use client";

import type { ReactNode, RefObject } from "react";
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
import { Ellipsis, GripVertical } from "lucide-react";
import { IconTip } from "@/components/tool/icon-tip";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { TooltipProvider } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

export const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

interface SortableTilesProps {
  /** Name of the list for screen readers. */
  label: string;
  /** What a tile shows, e.g. "page". */
  noun: string;
  /** Every tile, in order. */
  tiles: readonly { id: string; name: string }[];
  onMove: (from: number, to: number) => void;
  listRef?: RefObject<HTMLOListElement | null>;
  className: string;
  /** One SortableTile for each of the tiles. */
  children: ReactNode;
}

/**
 * A grid of tiles. Reorder by dragging a tile's handle (mouse, touch, or keyboard: Space to pick up,
 * arrows to move, Space to drop) or with the Move items in its "More actions" menu.
 */
export function SortableTiles({ label, noun, tiles, onMove, listRef, className, children }: SortableTilesProps) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const indexOf = (id: UniqueIdentifier) => tiles.findIndex((tile) => tile.id === id);
  const nameOf = (id: UniqueIdentifier) => tiles[indexOf(id)]?.name ?? capitalize(noun);

  // Screen-reader messages in plain words. The drop itself is announced by the tool.
  const announcements: Announcements = {
    onDragStart: ({ active }) => `Picked up ${nameOf(active.id)}, position ${indexOf(active.id) + 1} of ${tiles.length}.`,
    onDragOver: ({ active, over }) =>
      over ? `${nameOf(active.id)} is over position ${indexOf(over.id) + 1} of ${tiles.length}.` : undefined,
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
          draggable: `To reorder, press Space to pick up the ${noun}, use the arrow keys to move it, then press Space to drop it, or Escape to cancel.`,
        },
      }}
    >
      <SortableContext items={tiles.map(({ id }) => id)} strategy={rectSortingStrategy}>
        <TooltipProvider>
          <ol ref={listRef} aria-label={label} className={className}>
            {children}
          </ol>
        </TooltipProvider>
      </SortableContext>
    </DndContext>
  );
}

interface SortableTileProps {
  id: string;
  /** Used inside button labels, e.g. "page 3". */
  name: string;
  index: number;
  count: number;
  onMove: (from: number, to: number) => void;
  selected?: boolean;
  /** For useVisiblePages. */
  pageIndex?: number;
  /** More items for the menu, under the Move ones. */
  menu?: ReactNode;
  children: ReactNode;
}

/** A tile with its handle, position and menu. The tool adds the picture and the buttons. */
export function SortableTile({ id, name, index, count, onMove, selected, pageIndex, menu, children }: SortableTileProps) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id });
  const isFirst = index === 0;
  const isLast = index === count - 1;
  return (
    <li
      ref={setNodeRef}
      data-page-index={pageIndex}
      // Applied through the DOM style API after hydration, which CSP style-src 'self' allows.
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(
        "relative flex min-w-0 flex-col rounded-lg border-2 bg-card px-1 pb-1",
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
            {menu && (
              <>
                <DropdownMenuSeparator />
                {menu}
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {children}
    </li>
  );
}

interface TileButtonProps {
  tip: string;
  label: string;
  icon: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  /** Turns red when pointed at. */
  removes?: boolean;
}

/** One of the buttons at the bottom of a tile. */
export function TileButton({ tip, label, icon, onClick, disabled, removes }: TileButtonProps) {
  return (
    <IconTip text={tip}>
      <Button
        variant="ghost"
        size="icon"
        className={cn("[&_svg]:size-5", removes && "text-muted-foreground hover:text-destructive")}
        aria-label={label}
        disabled={disabled}
        onClick={onClick}
      >
        {icon}
      </Button>
    </IconTip>
  );
}
