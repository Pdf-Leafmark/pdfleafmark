"use client";

import { useEffect, useReducer, useRef, useState } from "react";
import { findFont } from "@/components/watermark/fonts";
import {
  isMarkup,
  keepInside,
  moveItemBy,
  placeCard,
  type Item,
  type ItemKind,
  type NewItem,
  type TextItem,
} from "@/lib/annotate/items";
import { measureTextItem, type FontFace } from "@/lib/browser/annotation-pictures";
import { loadMarkFont } from "@/lib/browser/watermark-image";
import { canRedo, canUndo, historyReducer, newHistory } from "@/lib/history";
import { MAX_ANNOTATIONS, NOTE_CARD, NOTE_ICON } from "@/lib/pdf/annotations";
import type { Point, Size } from "@/lib/pdf/page-geometry";
import { DEFAULT_STYLE, isDrawing, type Style, type ToolName } from "./tools";
import type { StoredPicture } from "@/components/tool/use-pictures";

type Items = readonly Item[];

const EMPTY_HISTORY = newHistory<Items>([]);

/** The font of a text. Fonts with one weight ignore bold. */
export function faceOf({ font, bold }: Pick<TextItem, "font" | "bold">): FontFace {
  const { family, weight, regular } = findFont(font);
  return { family, weight: bold || regular === null ? weight : regular };
}

function measured(item: TextItem): TextItem {
  return { ...item, ...measureTextItem(item.text, item.size, faceOf(item)) };
}

/** What a change of style means for an item, if anything. */
function restyle(item: Item, style: Partial<Style>): Item {
  switch (item.kind) {
    case "highlight":
      return { ...item, color: style.highlight ?? item.color };
    case "text": {
      const { ink = item.color, size = item.size, font = item.font, bold = item.bold } = style;
      return measured({ ...item, color: ink, size, font, bold });
    }
    case "note":
      return { ...item, opacity: style.noteOpacity ?? item.opacity };
    case "image":
      return { ...item, opacity: style.imageOpacity ?? item.opacity };
    case "signature":
      return item;
    case "underline":
    case "strikethrough":
      return { ...item, color: style.ink ?? item.color };
    default:
      return { ...item, color: style.ink ?? item.color, thickness: style.thickness ?? item.thickness };
  }
}

/** Style changes in quick succession (a slider, the colour picker) are one undo step. */
const SETTLE_MS = 600;

const swap = (id: number, change: (item: Item) => Item) => (items: Items) =>
  items.map((item) => (item.id === id ? change(item) : item));

interface EditorOptions {
  /** Tells screen readers what happened. */
  announce: (message: string) => void;
  onLimit: () => void;
  /** Shows a page, so that an undone or redone change can be seen. */
  onPage: (page: number) => void;
}

/** Everything about the annotations of the opened PDF, except the page being looked at. */
export function useEditor({ announce, onLimit, onPage }: EditorOptions) {
  const [history, dispatch] = useReducer(historyReducer<Items>, EMPTY_HISTORY);
  const [tool, setToolName] = useState<ToolName>("highlight");
  const [style, setStyle] = useState<Style>(DEFAULT_STYLE);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  /** The text or note that is open for typing. A new text disappears if nothing is typed. */
  const [editing, setEditing] = useState<{ id: number; isNew: boolean } | null>(null);
  const nextId = useRef(1);
  const settleTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(settleTimer.current), []);

  const items = history.value;
  const selected = items.find((item) => item.id === selectedId) ?? null;
  const editingItem = items.find((item) => item.id === editing?.id) ?? null;

  /** Text is measured again once its font has arrived. */
  async function loadFont(font: string, bold: boolean, text: string) {
    await loadMarkFont({ ...faceOf({ font, bold }), text, color: "" });
    dispatch({
      type: "adjust",
      change: (all) => all.map((item) => (item.kind === "text" && item.font === font ? measured(item) : item)),
    });
  }

  function settle() {
    clearTimeout(settleTimer.current);
    dispatch({ type: "settle" });
  }

  function closeEditing() {
    if (!editing) return;
    setEditing(null);
    if (editingItem?.kind === "text" && editingItem.text.trim() === "") {
      setSelectedId(null);
      if (editing.isNew) {
        dispatch({ type: "abandon" });
        return;
      }
      dispatch({ type: "live", change: (all) => all.filter((item) => item.id !== editing.id) });
    }
    settle();
  }

  function openEditing(id: number) {
    closeEditing();
    settle();
    setSelectedId(id);
    setEditing({ id, isNew: false });
  }

  function setTool(next: ToolName) {
    closeEditing();
    setSelectedId(null);
    setToolName(next);
    if (next === "text") void loadFont(style.font, style.bold, "a");
  }

  /** Adds a finished item. Placed items are selected, so they can be adjusted right away. */
  function add(item: NewItem, page: number, label: string): number | null {
    if (items.length >= MAX_ANNOTATIONS) {
      onLimit();
      return null;
    }
    settle(); // so that dropping an empty text drops nothing else
    const id = nextId.current++;
    const added = { ...item, id, page } as Item;
    const typing = item.kind === "text";
    dispatch({ type: typing ? "live" : "change", change: (all) => [...all, added] });
    if (!isMarkup(item.kind) && item.kind !== "pen") {
      setToolName("select");
      setSelectedId(id);
    }
    if (typing || item.kind === "note") setEditing({ id, isNew: true });
    announce(`${label} added.`);
    return id;
  }

  /**
   * Places something of the usual size with its middle at a point.
   * @param card Size of a note's card on the screen, in points.
   */
  function place(kind: ItemKind, at: Point, page: number, size: Size, label: string, picture?: StoredPicture, card: Size = NOTE_CARD) {
    const { ink: color, thickness } = style;
    const centred = (width: number, height: number) =>
      ({ ...keepInside({ x: at.x - width / 2, y: at.y - height / 2 }, { width, height }, size), width, height });
    switch (kind) {
      case "text": {
        const { font, bold, size: textSize } = style;
        const text = { kind, text: "", color, size: textSize, font, bold, ...measureTextItem("", textSize, faceOf(style)) };
        add({ ...text, x: at.x, y: at.y - text.height / 2 }, page, label);
        void loadFont(font, bold, "a");
        return;
      }
      case "note": {
        const { x, y } = centred(NOTE_ICON, NOTE_ICON);
        add({ kind, x, y, card: placeCard({ x, y }, card, size), text: "", opacity: style.noteOpacity }, page, label);
        return;
      }
      case "image":
      case "signature": {
        if (!picture) return;
        // A third of the page, and never taller than half of it.
        const width = Math.min(size.width / 3, (size.height / 2) * picture.aspect);
        const opacity = kind === "image" ? style.imageOpacity : 1;
        add({ kind, ...centred(width, width / picture.aspect), picture: picture.id, opacity }, page, label);
        return;
      }
      case "rectangle":
      case "ellipse":
        add({ kind, ...centred(size.width / 4, size.width / 6), color, thickness }, page, label);
        return;
      case "line":
      case "arrow": {
        const half = size.width / 8;
        add({ kind, from: { x: at.x - half, y: at.y }, to: { x: at.x + half, y: at.y }, color, thickness }, page, label);
        return;
      }
      case "pen":
        return;
      default: {
        const box = centred(size.width / 3, 20);
        add({ kind, rects: [box], color: kind === "highlight" ? style.highlight : color, snapped: false }, page, label);
      }
    }
  }

  function applyStyle(changes: Partial<Style>) {
    setStyle((current) => ({ ...current, ...changes }));
    if (selected) {
      dispatch({ type: "live", change: swap(selected.id, (item) => restyle(item, changes)) });
      clearTimeout(settleTimer.current);
      // A text being typed becomes one step when it is closed.
      if (editingItem?.kind !== "text") settleTimer.current = setTimeout(settle, SETTLE_MS);
    }
    if (changes.font !== undefined || changes.bold !== undefined) {
      const { font, bold } = { ...style, ...(selected?.kind === "text" ? selected : {}), ...changes };
      void loadFont(font, bold, selected?.kind === "text" ? selected.text : "a");
    }
  }

  function remove(id: number) {
    setEditing(null);
    setSelectedId(null);
    if (editing?.isNew && editing.id === id && editingItem?.kind === "text") dispatch({ type: "abandon" });
    else dispatch({ type: "change", change: (all) => all.filter((item) => item.id !== id) });
    announce("Annotation deleted.");
  }

  function step(type: "undo" | "redo") {
    setEditing(null);
    setSelectedId(null);
    const after = historyReducer(history, { type }).value;
    const changed = after.find((item) => !items.includes(item)) ?? items.find((item) => !after.includes(item));
    if (changed) onPage(changed.page);
    dispatch({ type });
    announce(type === "undo" ? "Undone." : "Redone.");
  }

  function clear() {
    clearTimeout(settleTimer.current);
    dispatch({ type: "reset", value: [] });
    setToolName("highlight");
    setStyle(DEFAULT_STYLE);
    setSelectedId(null);
    setEditing(null);
  }

  return {
    items,
    tool,
    setTool,
    /** The look of the selected item, or of the next one. */
    style: selected ? styleOf(selected, style) : style,
    applyStyle,
    selected,
    select: setSelectedId,
    editing: editingItem,
    openEditing,
    closeEditing,
    add,
    place,
    remove,
    /** Shows a change at once. Call `settle` when it is finished, or `abandon` to drop it. */
    live: (id: number, change: (item: Item) => Item) => dispatch({ type: "live", change: swap(id, change) }),
    settle,
    abandon: () => dispatch({ type: "abandon" }),
    /** One finished move, as with the arrow keys. */
    nudge: (id: number, dx: number, dy: number, size: Size) =>
      dispatch({ type: "change", change: swap(id, (item) => moveItemBy(item, dx, dy, size)) }),
    change: (id: number, change: (item: Item) => Item) => dispatch({ type: "change", change: swap(id, change) }),
    type: (id: number, text: string) =>
      dispatch({
        type: "live",
        change: swap(id, (item) => {
          if (item.kind === "text") return measured({ ...item, text });
          return item.kind === "note" ? { ...item, text } : item;
        }),
      }),
    canUndo: canUndo(history),
    canRedo: canRedo(history),
    undo: () => step("undo"),
    redo: () => step("redo"),
    clear,
  };
}

export type Editor = ReturnType<typeof useEditor>;

function styleOf(item: Item, style: Style): Style {
  switch (item.kind) {
    case "highlight":
      return { ...style, highlight: item.color };
    case "text":
      return { ...style, ink: item.color, size: item.size, font: item.font, bold: item.bold };
    case "note":
      return { ...style, noteOpacity: item.opacity };
    case "image":
      return { ...style, imageOpacity: item.opacity };
    case "signature":
      return style;
    case "underline":
    case "strikethrough":
      return { ...style, ink: item.color };
    default:
      return { ...style, ink: item.color, thickness: item.thickness };
  }
}

/** Whether an item can be dragged while a tool is active, without choosing Select first. */
export function isGrabbable(item: Item, tool: ToolName): boolean {
  if (tool === "select") return true;
  if (item.kind === "image") return !isDrawing(tool);
  return item.kind === "note" || item.kind === "text" || item.kind === "signature";
}
