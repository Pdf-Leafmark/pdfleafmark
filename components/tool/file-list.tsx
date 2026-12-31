"use client";

import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type Announcements,
  type DragEndEvent,
  type Modifier,
  type UniqueIdentifier,
} from "@dnd-kit/core";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ArrowDown, ArrowUp, FileWarning, GripVertical, LockKeyhole, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatFileSize } from "@/lib/format";
import { cn } from "@/lib/utils";
import { RemovePasswordLink } from "./open-problem";
import type { ThumbnailState } from "./use-thumbnails";

export interface ListedFile {
  id: string;
  name: string;
  size: number;
  file: File;
}

interface FileListProps {
  files: readonly ListedFile[];
  /** First-page previews keyed by file id. Missing entries show a loading placeholder. */
  thumbnails: Readonly<Record<string, ThumbnailState>>;
  onMove: (from: number, to: number) => void;
  onRemove: (id: string) => void;
  disabled?: boolean;
}

/** Keeps dragged items on the vertical axis (avoids pulling in @dnd-kit/modifiers for one line). */
const restrictToVertical: Modifier = ({ transform }) => ({ ...transform, x: 0 });

/**
 * Ordered, vertically stacked list of selected files. Reorder by dragging the handle
 * (mouse, touch, or keyboard: Space to pick up, arrows to move, Space to drop) or with the
 * Move up / Move down buttons.
 */
export function FileList({ files, thumbnails, onMove, onRemove, disabled = false }: FileListProps) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const nameOf = (id: UniqueIdentifier) => files.find((f) => f.id === id)?.name ?? "File";
  const positionOf = (id: UniqueIdentifier) => files.findIndex((f) => f.id === id) + 1;

  // Screen-reader messages in plain words. The drop itself is announced by the parent.
  const announcements: Announcements = {
    onDragStart: ({ active }) => `Picked up ${nameOf(active.id)}, position ${positionOf(active.id)} of ${files.length}.`,
    onDragOver: ({ active, over }) =>
      over ? `${nameOf(active.id)} is over position ${positionOf(over.id)} of ${files.length}.` : undefined,
    onDragEnd: () => undefined,
    onDragCancel: ({ active }) => `Move cancelled. ${nameOf(active.id)} stays at position ${positionOf(active.id)}.`,
  };

  function handleDragEnd({ active, over }: DragEndEvent) {
    if (!over || active.id === over.id) return;
    onMove(positionOf(active.id) - 1, positionOf(over.id) - 1);
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      modifiers={[restrictToVertical]}
      onDragEnd={handleDragEnd}
      accessibility={{
        announcements,
        screenReaderInstructions: {
          draggable:
            "To reorder, press Space to pick up the file, use the Up and Down arrow keys to move it, then press Space to drop it, or Escape to cancel.",
        },
      }}
    >
      <SortableContext items={files.map((f) => f.id)} strategy={verticalListSortingStrategy} disabled={disabled}>
        <ol className="flex flex-col gap-2" aria-label="Selected files, in merge order">
          {files.map((file, index) => (
            <SortableFileRow
              key={file.id}
              file={file}
              index={index}
              count={files.length}
              thumbnail={thumbnails[file.id] ?? { status: "loading" }}
              disabled={disabled}
              onMove={onMove}
              onRemove={onRemove}
            />
          ))}
        </ol>
      </SortableContext>
    </DndContext>
  );
}

function SortableFileRow({
  file,
  index,
  count,
  thumbnail,
  disabled,
  onMove,
  onRemove,
}: {
  file: ListedFile;
  index: number;
  count: number;
  thumbnail: ThumbnailState;
  disabled: boolean;
  onMove: (from: number, to: number) => void;
  onRemove: (id: string) => void;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: file.id,
    disabled,
  });

  return (
    <li
      ref={setNodeRef}
      // Applied through the DOM style API after hydration, which CSP style-src 'self' allows.
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(
        "relative flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border bg-card p-2 pr-3 sm:flex-nowrap",
        isDragging && "z-10 border-primary shadow-lg",
      )}
    >
      <button
        ref={setActivatorNodeRef}
        type="button"
        {...attributes}
        {...listeners}
        aria-label={`Drag to reorder ${file.name}`}
        disabled={disabled}
        // touch-none lets a finger drag the handle instead of scrolling the page.
        className="flex size-11 shrink-0 cursor-grab touch-none items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none active:cursor-grabbing disabled:opacity-50"
      >
        <GripVertical className="size-5" aria-hidden="true" />
      </button>

      <span
        className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground tabular-nums"
        aria-hidden="true"
      >
        {index + 1}
      </span>

      <ThumbnailSlot name={file.name} thumbnail={thumbnail} />

      <div className="min-w-0 flex-1">
        {/* File names are untrusted: rendered as plain text only. */}
        <p className="truncate text-sm font-medium" title={file.name}>
          <span className="sr-only">{index + 1}. </span>
          {file.name}
        </p>
        <FileDetails file={file.file} thumbnail={thumbnail} />
      </div>

      {/* On phones the actions drop to their own row so the file name keeps its space. */}
      <div className="flex basis-full items-center gap-2 pl-14 sm:basis-auto sm:pl-0">
        <Button
          variant="outline"
          size="icon"
          aria-label={`Move ${file.name} up`}
          disabled={disabled || index === 0}
          onClick={() => onMove(index, index - 1)}
        >
          <ArrowUp className="size-5" aria-hidden="true" />
        </Button>
        <Button
          variant="outline"
          size="icon"
          aria-label={`Move ${file.name} down`}
          disabled={disabled || index === count - 1}
          onClick={() => onMove(index, index + 1)}
        >
          <ArrowDown className="size-5" aria-hidden="true" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="ml-auto text-muted-foreground hover:text-destructive sm:ml-2"
          aria-label={`Remove ${file.name}`}
          disabled={disabled}
          onClick={() => onRemove(file.id)}
        >
          <X className="size-5" aria-hidden="true" />
        </Button>
      </div>
    </li>
  );
}

/** True for a file that must be unlocked before its pages can be used. */
export function isProtected(thumbnail: ThumbnailState | undefined): boolean {
  if (thumbnail?.status === "ready") return thumbnail.encrypted;
  return thumbnail?.status === "error" && (thumbnail.reason === "password" || thumbnail.reason === "certificate");
}

/** How many files can't be used, and why. */
export function countBlocked(files: readonly ListedFile[], thumbnails: Readonly<Record<string, ThumbnailState>>) {
  const count = { unreadable: 0, protected: 0 };
  for (const { id } of files) {
    const thumbnail = thumbnails[id];
    if (thumbnail?.status === "error" && thumbnail.reason === "invalid") count.unreadable += 1;
    if (isProtected(thumbnail)) count.protected += 1;
  }
  return count;
}

/** Fixed-size slot, so rows do not jump when the preview arrives. */
export function ThumbnailSlot({ name, thumbnail }: { name: string; thumbnail: ThumbnailState }) {
  return (
    <div className="flex h-20 w-16 shrink-0 items-center justify-center overflow-hidden rounded border bg-muted">
      {thumbnail.status === "ready" ? (
        // A plain <img>: the source is a local blob: URL, which next/image cannot optimise anyway.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={thumbnail.url}
          width={thumbnail.width}
          height={thumbnail.height}
          alt={`First page of ${name}`}
          draggable={false}
          className="max-h-full max-w-full bg-white object-contain"
        />
      ) : thumbnail.status === "loading" ? (
        <div className="size-full animate-pulse bg-muted-foreground/15" aria-hidden="true" />
      ) : thumbnail.reason === "password" || thumbnail.reason === "certificate" ? (
        <LockKeyhole className="size-6 text-muted-foreground" aria-hidden="true" />
      ) : (
        <FileWarning className="size-6 text-destructive" aria-hidden="true" />
      )}
    </div>
  );
}

const FAILURE_TEXT = {
  password: "Password protected",
  certificate: "Protected with a certificate, so it can't be opened here",
  invalid: "This file can't be read. It may be damaged.",
  timeout: "Preview took too long",
  memory: "Too large to preview",
} as const;

export function FileDetails({ file, thumbnail }: { file: File; thumbnail: ThumbnailState }) {
  const { size } = file;
  if (thumbnail.status === "error") {
    return (
      <p className={cn("text-xs", thumbnail.reason === "invalid" ? "text-destructive" : "text-muted-foreground")}>
        {formatFileSize(size)} · {FAILURE_TEXT[thumbnail.reason]}
        {thumbnail.reason === "password" && (
          <>
            {" · "}
            <RemovePasswordLink file={file}>Remove password</RemovePasswordLink>
          </>
        )}
      </p>
    );
  }
  if (thumbnail.status === "ready" && thumbnail.encrypted) {
    return (
      <p className="text-xs text-muted-foreground">
        {formatFileSize(size)} · Has restrictions · <RemovePasswordLink file={file}>Remove restrictions</RemovePasswordLink>
      </p>
    );
  }
  const pages =
    thumbnail.status === "ready" ? ` · ${thumbnail.pageCount} ${thumbnail.pageCount === 1 ? "page" : "pages"}` : "";
  return (
    <p className="text-xs text-muted-foreground">
      {formatFileSize(size)}
      {pages}
    </p>
  );
}
