"use client";

import { useLayoutEffect, useRef, type KeyboardEvent, type PointerEvent } from "react";
import { GripHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LINE_HEIGHT, keepInside, type NoteItem, type TextItem } from "@/lib/annotate/items";
import { MAX_TEXT_LENGTH } from "@/lib/pdf/annotations";
import type { Point, Size } from "@/lib/pdf/page-geometry";
import { faceOf, type Editor } from "./use-editor";

/**
 * The text or note that is open for typing, on top of the page. Rendered only while editing, so
 * inline styles never reach the prerendered HTML (CSP style-src 'self').
 */

const percent = (value: number, total: number) => `${(value / total) * 100}%`;

export const ARROWS: Partial<Record<string, readonly [number, number]>> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

/**
 * Puts the cursor in a field when it opens. Only for fields that open because the visitor asked
 * to write, so the focus never moves by itself.
 */
function useFocusOnOpen() {
  const field = useRef<HTMLTextAreaElement>(null);
  // Not useEffect: phones may only show their keyboard if the focus moves right away.
  useLayoutEffect(() => field.current?.focus(), []);
  return field;
}

export function TextEditor({ item, page, editor }: { item: TextItem; page: Size; editor: Editor }) {
  const field = useFocusOnOpen();
  const { family, weight } = faceOf(item);
  return (
    <textarea
      ref={field}
      aria-label="Text"
      value={item.text}
      maxLength={MAX_TEXT_LENGTH}
      wrap="off"
      spellCheck={false}
      onChange={(e) => editor.type(item.id, e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Escape") editor.closeEditing();
      }}
      className="absolute z-10 resize-none overflow-hidden rounded-xs bg-background/80 p-0 whitespace-pre outline-2 outline-offset-2 outline-primary outline-dashed"
      style={{
        left: percent(item.x, page.width),
        top: percent(item.y, page.height),
        // Some room for the next letter.
        width: percent(item.width + item.size, page.width),
        height: percent(item.height, page.height),
        // cqw: a hundredth of the page's width on the screen.
        fontSize: `${(item.size / page.width) * 100}cqw`,
        lineHeight: LINE_HEIGHT,
        fontFamily: `${family}, sans-serif`,
        fontWeight: weight,
        color: item.color,
      }}
    />
  );
}

/** Side of the card on the screen, in CSS pixels. Must match the classes below. */
export const CARD_PX: Size = { width: 224, height: 176 };

/** A note's text. The card has its own place on the page, apart from the icon. */
export function NoteCard({ item, page, editor }: { item: NoteItem; page: Size; editor: Editor }) {
  const card = useRef<HTMLDivElement>(null);
  const field = useFocusOnOpen();
  const grip = useRef<{ pointer: Point; from: Point; scale: number } | null>(null);
  const alpha = `${Math.round(item.opacity * 100)}%`;

  /** Where the card is on the screen and how many pixels a point takes. */
  function measure() {
    // Not offsetLeft and clientWidth: they are whole pixels, so the card would jump a little when grabbed.
    const at = card.current!.getBoundingClientRect();
    const sheet = card.current!.offsetParent!.getBoundingClientRect();
    const scale = sheet.width / page.width;
    return { scale, from: { x: (at.x - sheet.x) / scale, y: (at.y - sheet.y) / scale } };
  }

  const move = (to: Point, scale: number) => {
    const size = { width: CARD_PX.width / scale, height: CARD_PX.height / scale };
    editor.live(item.id, (note) => (note.kind === "note" ? { ...note, card: keepInside(to, size, page) } : note));
  };

  function onPointerDown(event: PointerEvent<HTMLButtonElement>) {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    editor.settle();
    grip.current = { pointer: { x: event.clientX, y: event.clientY }, ...measure() };
  }

  function onPointerMove(event: PointerEvent) {
    if (!grip.current) return;
    const { pointer, from, scale } = grip.current;
    move({ x: from.x + (event.clientX - pointer.x) / scale, y: from.y + (event.clientY - pointer.y) / scale }, scale);
  }

  function drop() {
    if (!grip.current) return;
    grip.current = null;
    editor.settle();
  }

  function onKeyDown(event: KeyboardEvent) {
    const arrow = ARROWS[event.key];
    if (!arrow) return;
    event.preventDefault();
    const { from, scale } = measure();
    const step = event.shiftKey ? 30 : 6;
    editor.settle();
    move({ x: from.x + arrow[0] * step, y: from.y + arrow[1] * step }, scale);
    editor.settle();
  }

  return (
    <div
      ref={card}
      role="group"
      aria-label="Note card"
      onKeyDown={(e) => {
        if (e.key === "Escape") editor.closeEditing();
      }}
      className="absolute z-10 flex h-44 w-56 flex-col overflow-hidden rounded-lg border border-note-border text-foreground shadow-lg"
      style={{
        left: `min(${percent(item.card.x, page.width)}, 100% - 14rem)`,
        top: `min(${percent(item.card.y, page.height)}, 100% - 11rem)`,
        // Only the paper fades. The words stay easy to read.
        backgroundColor: `color-mix(in srgb, var(--note-paper) ${alpha}, transparent)`,
      }}
    >
      <button
        type="button"
        aria-label="Move note card. Use the arrow keys."
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={drop}
        onPointerCancel={drop}
        onKeyDown={onKeyDown}
        className="flex min-h-11 cursor-move touch-none items-center gap-2 px-3 text-sm font-medium outline-none select-none focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:ring-inset"
        style={{ backgroundColor: `color-mix(in srgb, var(--note) ${alpha}, transparent)` }}
      >
        <GripHorizontal className="size-4" aria-hidden="true" />
        Drag to move
      </button>
      <textarea
        ref={field}
        aria-label="Note text"
        placeholder="Write a note"
        value={item.text}
        maxLength={MAX_TEXT_LENGTH}
        onChange={(e) => editor.type(item.id, e.target.value)}
        onBlur={editor.settle}
        className="min-h-0 flex-1 resize-none bg-transparent px-3 py-2 text-base outline-none placeholder:text-foreground/70 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset"
      />
      <div className="flex gap-1 p-1">
        <Button variant="ghost" className="flex-1" onClick={editor.closeEditing}>
          Done
        </Button>
        <Button variant="ghost" className="flex-1" onClick={() => editor.remove(item.id)}>
          Delete note
        </Button>
      </div>
    </div>
  );
}
