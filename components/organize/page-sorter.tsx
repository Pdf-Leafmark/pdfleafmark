"use client";

import { Check, Copy, RotateCwSquare, Trash2 } from "lucide-react";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { SortableTile, SortableTiles, TileButton, capitalize } from "@/components/tool/sortable-tiles";
import { PageThumb, ThumbSlot, rotateClass } from "@/components/tool/page-thumb";
import type { PageState } from "@/components/tool/use-page-previews";
import { useVisiblePages } from "@/components/tool/use-visible-pages";
import type { OrganizeItem } from "@/lib/pdf/organize-plan";
import { cn } from "@/lib/utils";

export type EditMode = "single" | "select";

/** "page 3", "page 3 (copy)" or "blank page": used inside sentences and button labels. */
export function itemName(item: OrganizeItem): string {
  if (item.kind === "blank") return "blank page";
  return `page ${item.source + 1}${item.copy ? " (copy)" : ""}`;
}

export { capitalize };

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
 * The pages of the document being organized, as a grid of tiles that can be reordered.
 *
 * In single mode each tile has Rotate, Duplicate and Delete buttons. In select mode tapping a
 * tile selects it instead, and the tool shows bulk actions.
 */
export function PageSorter({ items, pages, onVisible, mode, selected, onToggle, onMove, ...actions }: PageSorterProps) {
  // Watched again whenever the tiles change.
  const listRef = useVisiblePages(items, onVisible);
  return (
    <SortableTiles
      label="Pages, in their new order"
      noun="page"
      tiles={items.map((item) => ({ id: item.id, name: capitalize(itemName(item)) }))}
      onMove={onMove}
      listRef={listRef}
      className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5"
    >
      {items.map((item, index) => (
        <PageTile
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
    </SortableTiles>
  );
}

function PageTile({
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
  const name = itemName(item);
  const label = capitalize(name);
  const caption = [
    item.kind === "blank" ? "Blank page" : `Page ${item.source + 1}`,
    item.kind === "page" && item.copy ? "copy" : null,
    item.rotation ? `${item.rotation}°` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const preview = <Thumb item={item} pages={pages} label={label} />;

  return (
    <SortableTile
      {...{ name, index, count, onMove, selected }}
      id={item.id}
      pageIndex={item.kind === "page" ? item.source : item.sizeOf}
      menu={<DropdownMenuItem onSelect={() => onInsertBlank(index + 1)}>Insert blank page after</DropdownMenuItem>}
    >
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
          <TileButton
            tip="Rotate 90° clockwise"
            label={`Rotate ${name}, position ${index + 1}`}
            icon={<RotateCwSquare aria-hidden="true" />}
            onClick={() => onRotate(item.id)}
          />
          <TileButton
            tip="Duplicate page"
            label={`Duplicate ${name}, position ${index + 1}`}
            icon={<Copy aria-hidden="true" />}
            onClick={() => onDuplicate(item.id)}
          />
          <TileButton
            tip="Delete page"
            label={`Delete ${name}, position ${index + 1}`}
            icon={<Trash2 aria-hidden="true" />}
            disabled={count === 1}
            onClick={() => onRemove(item.id)}
            removes
          />
        </div>
      )}
    </SortableTile>
  );
}

/** A page's preview, or a drawn sheet for a blank page. */
function Thumb({ item, pages, label }: { item: OrganizeItem; pages: Readonly<Record<number, PageState>>; label: string }) {
  if (item.kind === "page") return <PageThumb state={pages[item.source]} rotation={item.rotation} label={label} />;
  const model = pages[item.sizeOf];
  const landscape = model?.status === "ready" && model.width > model.height;
  return (
    <ThumbSlot>
      <div
        role="img"
        aria-label={label}
        className={cn(
          "border bg-white shadow-xs",
          landscape ? "aspect-[4/3] w-[85%]" : "aspect-[3/4] h-[85%]",
          rotateClass(item.rotation),
        )}
      />
    </ThumbSlot>
  );
}
