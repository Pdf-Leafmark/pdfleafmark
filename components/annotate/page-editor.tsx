"use client";

import {
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type Ref,
} from "react";
import { ChevronLeft, ChevronRight, FileWarning, Pencil, Scan, Trash2, ZoomIn, ZoomOut } from "lucide-react";
import type { PageState } from "@/components/tool/use-page-previews";
import { Button } from "@/components/ui/button";
import {
  boundsOf,
  dragHandle,
  handlePoint,
  handlesOf,
  isMarkup,
  type Item,
  type ItemKind,
} from "@/lib/annotate/items";
import { NOTE_ICON } from "@/lib/pdf/annotations";
import type { Point, Size } from "@/lib/pdf/page-geometry";
import { textLines, type Word } from "@/lib/pdf/text-markup";
import { cn } from "@/lib/utils";
import { ItemArt } from "./item-art";
import { ARROWS, CARD_PX, NoteCard, TextEditor } from "./open-item";
import { isDrawing, toolLabel } from "./tools";
import { isGrabbable, type Editor } from "./use-editor";
import { usePageGestures } from "./use-page-gestures";
import type { StoredPicture } from "./use-pictures";

const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3] as const;
const MAX_ZOOM = 4;

/** The page's area. On computers it fills the window, with room for the buttons under it. */
const VIEW = "h-[52vh] md:h-[calc(100dvh-8rem)] md:min-h-80";

/** How tall a page gets at 100%, in rem. Wider pages reach the sides first. */
const FULL_HEIGHT = 80;

/** How far an arrow key moves something, in points. */
const STEP = 2;
const BIG_STEP = 20;

export interface PageEditorHandle {
  /** Places something in the middle of the part of the page that is in view. */
  insert: (kind: ItemKind, picture?: StoredPicture) => void;
}

interface PageEditorProps {
  ref: Ref<PageEditorHandle>;
  page: PageState | undefined;
  index: number;
  pageCount: number;
  onPage: (index: number) => void;
  editor: Editor;
  words: readonly Word[];
  pictures: Readonly<Record<string, StoredPicture>>;
  /** The page was pressed with a tool that places something. */
  onPlace: (place: (picture?: StoredPicture) => void) => void;
  announce: (message: string) => void;
}

/** One page at a time, with its annotations on top. */
export function PageEditor(props: PageEditorProps) {
  const { page, index, pageCount, onPage } = props;
  const [zoom, setZoom] = useState(1);
  const smaller = ZOOMS.findLast((z) => z < zoom - 0.01);
  const larger = ZOOMS.find((z) => z > zoom + 0.01);
  /** The zoom that shows the whole page, while it is in use. */
  const [fitted, setFitted] = useState<number | null>(null);
  const frame = useRef<HTMLDivElement>(null);

  function changeZoom(next: number) {
    setFitted(null);
    setZoom(Math.min(Math.max(next, ZOOMS[0]), MAX_ZOOM));
  }

  function toggleFit() {
    if (fitted !== null) {
      changeZoom(1);
      return;
    }
    const view = frame.current?.querySelector<HTMLElement>("[data-annotate-page]");
    const sheet = view?.firstElementChild;
    if (!view || !sheet) return;
    // A little less than the full height, so that rounding never leaves a scrollbar.
    const next = Math.min((zoom * (view.clientHeight - 1)) / sheet.getBoundingClientRect().height, 1);
    setFitted(next);
    setZoom(next);
  }

  return (
    <div ref={frame} className="rounded-xl border bg-muted p-2 md:p-4">
      {page?.status === "ready" ? (
        <Sheet key={index} {...props} page={page} zoom={zoom} onZoom={changeZoom} />
      ) : (
        <div className={cn("flex items-center justify-center", VIEW)}>
          {page?.status === "error" ? (
            <p className="flex flex-col items-center gap-2 text-center text-sm text-muted-foreground">
              <FileWarning className="size-6" aria-hidden="true" />
              This page can&apos;t be shown, so it can&apos;t be annotated. The other pages still can.
            </p>
          ) : (
            <div className="h-full w-1/2 animate-pulse rounded bg-muted-foreground/15" aria-hidden="true" />
          )}
        </div>
      )}
      <div className="mt-2 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 md:mt-4">
        <div className="flex items-center gap-2">
          <Button variant="outline" size="icon" aria-label="Previous page" onClick={() => onPage(index - 1)} disabled={index === 0}>
            <ChevronLeft aria-hidden="true" />
          </Button>
          <p className="text-sm tabular-nums" role="status">
            Page {index + 1} of {pageCount}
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
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="icon" aria-label="Zoom out" onClick={() => smaller && changeZoom(smaller)} disabled={!smaller}>
            <ZoomOut aria-hidden="true" />
          </Button>
          <p className="w-12 text-center text-sm tabular-nums">{Math.round(zoom * 100)}%</p>
          <Button variant="outline" size="icon" aria-label="Zoom in" onClick={() => larger && changeZoom(larger)} disabled={!larger}>
            <ZoomIn aria-hidden="true" />
          </Button>
          <Button
            variant="outline"
            aria-pressed={fitted !== null}
            onClick={toggleFit}
            disabled={page?.status !== "ready"}
            className={cn("px-3", fitted !== null && "border-primary bg-primary/5")}
          >
            <Scan aria-hidden="true" />
            Fit page
          </Button>
        </div>
      </div>
    </div>
  );
}

interface SheetProps extends PageEditorProps {
  page: Extract<PageState, { status: "ready" }>;
  zoom: number;
  onZoom: (zoom: number) => void;
}

function Sheet({ ref, page, index, editor, words, pictures, onPlace, announce, zoom, onZoom }: SheetProps) {
  const { tool, selected, editing } = editor;
  const scroller = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const pointerFocus = useRef(false);
  const size: Size = { width: page.width / page.scale, height: page.height / page.scale };
  const pixels = useShownWidth(sheet) / size.width || 1;
  useKeepMiddle(scroller, sheet, zoom);
  useFocusSelected(sheet, selected?.id ?? null, editing?.id ?? null);

  const placeAt = (kind: ItemKind, at: Point, picture?: StoredPicture) => {
    const card = { width: CARD_PX.width / pixels, height: CARD_PX.height / pixels };
    editor.place(kind, at, index, size, toolLabel(kind), picture, card);
  };

  useImperativeHandle(ref, () => ({
    insert(kind, picture) {
      const view = scroller.current!.getBoundingClientRect();
      const box = sheet.current!.getBoundingClientRect();
      const middle = (from: number, to: number) => (from + to) / 2;
      placeAt(
        kind,
        {
          x: (middle(Math.max(view.left, box.left), Math.min(view.right, box.right)) - box.left) / pixels,
          y: (middle(Math.max(view.top, box.top), Math.min(view.bottom, box.bottom)) - box.top) / pixels,
        },
        picture,
      );
    },
  }));

  const { draft, dragging, handlers } = usePageGestures({
    editor,
    page: size,
    index,
    words,
    scroller,
    zoom,
    onZoom,
    onPlace: (at) => {
      if (tool !== "select") onPlace((picture) => placeAt(tool, at, picture));
    },
  });

  const items = editor.items.filter((item) => item.page === index);
  const chosen = selected?.page === index ? selected : null;
  const open = editing?.page === index ? editing : null;

  function onItemKeyDown(event: KeyboardEvent, item: Item) {
    const arrow = ARROWS[event.key];
    if (arrow) {
      event.preventDefault(); // the page would scroll
      const step = event.shiftKey ? BIG_STEP : STEP;
      editor.nudge(item.id, arrow[0] * step, arrow[1] * step, size);
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (item.kind === "note" || item.kind === "text") editor.openEditing(item.id);
      else editor.select(item.id);
    }
  }

  return (
    <div
      ref={scroller}
      data-annotate-page
      role="group"
      aria-label={`Page ${index + 1}`}
      tabIndex={-1}
      className={cn("overflow-auto overscroll-contain rounded outline-none", VIEW)}
    >
      <div
        ref={sheet}
        className="@container relative mx-auto bg-white shadow-sm"
        style={{ width: `calc(${zoom} * min(100%, ${(FULL_HEIGHT * size.width) / size.height}rem))`, aspectRatio: `${size.width} / ${size.height}` }}
      >
        <svg
          data-testid="annotate-sheet"
          viewBox={`0 0 ${size.width} ${size.height}`}
          {...handlers}
          onPointerDownCapture={() => {
            pointerFocus.current = true;
          }}
          onPointerUpCapture={() => {
            pointerFocus.current = false;
          }}
          onPointerCancelCapture={() => {
            pointerFocus.current = false;
          }}
          className={cn(
            "absolute inset-0 size-full overflow-hidden select-none",
            isDrawing(tool) ? "cursor-crosshair touch-none" : "touch-manipulation",
            tool === "text" && "cursor-text",
          )}
        >
          <image href={page.url} width={size.width} height={size.height} preserveAspectRatio="none" />
          {items.map((item) => (
            <g
              key={item.id}
              data-item={item.id}
              data-kind={item.kind}
              role="button"
              tabIndex={0}
              aria-label={itemLabel(item)}
              aria-pressed={chosen?.id === item.id}
              onFocus={() => {
                if (!pointerFocus.current && chosen?.id !== item.id) editor.select(item.id);
              }}
              onKeyDown={(e) => onItemKeyDown(e, item)}
              className={cn(
                "outline-none",
                isGrabbable(item, tool) && "cursor-grab **:touch-none",
                // The open text is shown by its text field.
                open?.id === item.id && item.kind === "text" && "invisible",
              )}
            >
              {item.kind === "note" && (
                // The icon is small on phones, so the space around it can be pressed too.
                <circle
                  cx={item.x + NOTE_ICON / 2}
                  cy={item.y + NOTE_ICON / 2}
                  r={Math.max(NOTE_ICON / 2, 22 / pixels)}
                  fill="transparent"
                />
              )}
              <ItemArt item={item} pictures={pictures} filled={chosen?.id === item.id} />
            </g>
          ))}
          {draft && (
            <g className="pointer-events-none">
              <ItemArt item={draft} pictures={pictures} />
            </g>
          )}
          {open?.kind === "note" && (
            <path
              d={`M${open.x + NOTE_ICON / 2} ${open.y + NOTE_ICON / 2}L${open.card.x + 20 / pixels} ${open.card.y + 22 / pixels}`}
              strokeWidth={1.5 / pixels}
              className="pointer-events-none stroke-note-border"
            />
          )}
          {chosen && open?.kind !== "text" && <Selection item={chosen} editor={editor} page={size} pixels={pixels} />}
        </svg>
        {isMarkup(tool) && words.length > 0 && (
          <LineMarker editor={editor} words={words} index={index} page={size} announce={announce} />
        )}
        {open?.kind === "text" && <TextEditor key={open.id} item={open} page={size} editor={editor} />}
        {open?.kind === "note" && <NoteCard key={open.id} item={open} page={size} editor={editor} />}
        {chosen && !open && !dragging && <SelectedActions item={chosen} editor={editor} page={size} pixels={pixels} />}
      </div>
    </div>
  );
}

/** A name for screen readers, with the start of any text. */
function itemLabel(item: Item): string {
  const text = item.kind === "note" || item.kind === "text" ? item.text.trim().slice(0, 40) : "";
  return text ? `${toolLabel(item.kind)}: ${text}` : toolLabel(item.kind);
}

/** The width of an element on the screen, in CSS pixels. */
function useShownWidth(element: React.RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const node = element.current;
    if (!node) return;
    const observer = new ResizeObserver(() => setWidth(node.clientWidth));
    observer.observe(node);
    return () => observer.disconnect();
  }, [element]);
  return width;
}

/** Keeps looking at the same spot when the zoom changes. */
function useKeepMiddle(
  scroller: React.RefObject<HTMLElement | null>,
  sheet: React.RefObject<HTMLElement | null>,
  zoom: number,
) {
  const shown = useRef(zoom);
  useLayoutEffect(() => {
    const view = scroller.current;
    if (!view || !sheet.current || shown.current === zoom) return;
    const factor = zoom / shown.current;
    shown.current = zoom;
    // A page that is narrower than its area has space on both sides, which does not grow with it.
    const width = sheet.current.offsetWidth;
    const space = (pageWidth: number) => Math.max(0, (view.clientWidth - pageWidth) / 2);
    view.scrollTo({
      left: (view.scrollLeft + view.clientWidth / 2 - space(width / factor)) * factor + space(width) - view.clientWidth / 2,
      top: (view.scrollTop + view.clientHeight / 2) * factor - view.clientHeight / 2,
      behavior: "instant",
    });
  }, [scroller, sheet, zoom]);
}

/** Moves the focus to a newly selected item, so the keyboard works right away. */
function useFocusSelected(sheet: React.RefObject<HTMLElement | null>, selected: number | null, editing: number | null) {
  const previous = useRef<number | null>(null);
  useEffect(() => {
    const had = previous.current;
    previous.current = selected;
    if (editing !== null) return;
    if (selected !== null) {
      sheet.current?.querySelector<SVGElement>(`[data-item="${selected}"]`)?.focus({ preventScroll: true });
    } else if (had !== null && document.activeElement === document.body) {
      // The item is gone. Stay near it.
      sheet.current?.parentElement?.focus({ preventScroll: true });
    }
  }, [sheet, selected, editing]);
}

interface SelectionProps {
  item: Item;
  editor: Editor;
  page: Size;
  /** CSS pixels for each point. */
  pixels: number;
}

/** The dashed frame and the resize handles. */
function Selection({ item, editor, page, pixels }: SelectionProps) {
  const { x, y, width, height } = boundsOf(item);
  const pad = 4 / pixels;

  return (
    <>
      <rect
        data-testid="selection"
        x={x - pad}
        y={y - pad}
        width={width + 2 * pad}
        height={height + 2 * pad}
        fill="none"
        strokeWidth={1.5 / pixels}
        strokeDasharray={`${5 / pixels} ${3 / pixels}`}
        className="pointer-events-none stroke-primary"
      />
      {handlesOf(item).map((handle) => {
        const at = handlePoint(item, handle);
        return (
          <g
            key={handle}
            data-handle={handle}
            role="button"
            tabIndex={0}
            aria-label={{ corner: "Resize", from: "Move start", to: "Move end" }[handle]}
            onKeyDown={(event) => {
              const arrow = ARROWS[event.key];
              if (!arrow) return;
              event.preventDefault();
              const step = event.shiftKey ? BIG_STEP : STEP;
              editor.change(item.id, (current) => dragHandle(current, handle, arrow[0] * step, arrow[1] * step, page));
            }}
            className="group cursor-pointer outline-none **:touch-none"
          >
            <circle cx={at.x} cy={at.y} r={22 / pixels} fill="transparent" />
            <circle
              cx={at.x}
              cy={at.y}
              r={7 / pixels}
              strokeWidth={2 / pixels}
              className="fill-background stroke-primary group-focus-visible:fill-primary"
            />
          </g>
        );
      })}
    </>
  );
}

/** Delete, and Edit for text and notes, beside the selected item. */
function SelectedActions({ item, editor, page, pixels }: SelectionProps) {
  const { x, y, height } = boundsOf(item);
  const gap = 12;
  const needed = 52 + gap;
  const above = y * pixels > needed;
  const top = above ? y * pixels - needed : Math.min((y + height) * pixels + gap + 8, page.height * pixels - needed);
  const editable = item.kind === "text" || item.kind === "note";
  return (
    <div
      role="group"
      aria-label="Selected annotation"
      className="absolute z-10 flex rounded-md border bg-background p-0.5 shadow-md"
      style={{ left: `clamp(0px, ${x * pixels}px, 100% - ${editable ? 13 : 7}rem)`, top }}
    >
      {editable && (
        <Button variant="ghost" className="px-3" onClick={() => editor.openEditing(item.id)}>
          <Pencil aria-hidden="true" />
          Edit
        </Button>
      )}
      <Button variant="ghost" className="px-3" onClick={() => editor.remove(item.id)}>
        <Trash2 aria-hidden="true" />
        Delete
      </Button>
    </div>
  );
}

interface LineMarkerProps {
  editor: Editor;
  words: readonly Word[];
  index: number;
  page: Size;
  announce: (message: string) => void;
}

/** The keyboard's way to mark text: a line at a time. It lets the pointer through to the page. */
function LineMarker({ editor, words, index, page, announce }: LineMarkerProps) {
  const helpId = useId();
  const [line, setLine] = useState(0);
  const [focused, setFocused] = useState(false);
  const { tool, style } = editor;
  const lines = textLines(words);
  const { rect } = lines[line];
  const percent = (value: number, total: number) => `${(value / total) * 100}%`;

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const next = Math.min(Math.max(line + (event.key === "ArrowDown" ? 1 : -1), 0), lines.length - 1);
      setLine(next);
      announce(lines[next].text);
    } else if (event.key === "Enter" && isMarkup(tool)) {
      event.preventDefault();
      const color = tool === "highlight" ? style.highlight : style.ink;
      editor.add({ kind: tool, rects: [rect], color, snapped: true }, index, toolLabel(tool));
    }
  }

  return (
    <>
      <button
        type="button"
        aria-label="Mark text line by line"
        aria-describedby={helpId}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onKeyDown={onKeyDown}
        className={cn(
          "pointer-events-none absolute rounded-xs outline-none",
          focused && "ring-2 ring-primary ring-offset-2",
        )}
        style={{
          left: percent(rect.x, page.width),
          top: percent(rect.y, page.height),
          width: percent(rect.width, page.width),
          height: percent(rect.height, page.height),
        }}
      />
      <p id={helpId} className="sr-only">
        Use the up and down arrow keys to choose a line, then press Enter to mark it.
      </p>
    </>
  );
}
