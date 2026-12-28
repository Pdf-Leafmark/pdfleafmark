"use client";

import { useRef, useState, type PointerEvent, type RefObject } from "react";
import {
  dragHandle,
  isMarkup,
  moveItemBy,
  rectBetween,
  type Handle,
  type Item,
  type NewItem,
} from "@/lib/annotate/items";
import { MAX_PEN_POINTS } from "@/lib/pdf/annotations";
import type { Point, Size } from "@/lib/pdf/page-geometry";
import { isNearText, markWords, nearestWord, type Word } from "@/lib/pdf/text-markup";
import { isDrawing, toolLabel } from "./tools";
import { isGrabbable, type Editor } from "./use-editor";

type Gesture =
  | { kind: "move"; id: number; from: Point; origin: Item; wasSelected: boolean; moved: boolean }
  | { kind: "resize"; id: number; handle: Handle; from: Point; origin: Item }
  /** `word` is the word a mark started on, or -1 to draw a box. */
  | { kind: "draw"; from: Point; word: number; points: Point[] }
  | { kind: "place"; from: Point };

/** Shorter drags are taken for a press, in points. */
const MIN_DRAG = 4;

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

interface GestureOptions {
  editor: Editor;
  page: Size;
  index: number;
  words: readonly Word[];
  scroller: RefObject<HTMLDivElement | null>;
  zoom: number;
  onZoom: (zoom: number) => void;
  /** The page was pressed while a tool that places things is active. */
  onPlace: (at: Point) => void;
}

/** Drawing, placing, moving and resizing with a pointer. Two fingers move and zoom the page. */
export function usePageGestures({ editor, page, index, words, scroller, zoom, onZoom, onPlace }: GestureOptions) {
  const { tool, style } = editor;
  const gesture = useRef<Gesture | null>(null);
  const touches = useRef(new Map<number, Point>());
  const pinch = useRef<{ apart: number; zoom: number; middle: Point } | null>(null);
  const [draft, setDraft] = useState<NewItem | null>(null);
  const [dragging, setDragging] = useState(false);

  /** The pointer's position on the page, kept inside it. */
  function pointOnPage(event: PointerEvent<SVGSVGElement>): Point {
    const box = event.currentTarget.getBoundingClientRect();
    const along = (value: number, length: number) => Math.min(Math.max(value, 0), 1) * length;
    return {
      x: along((event.clientX - box.left) / box.width, page.width),
      y: along((event.clientY - box.top) / box.height, page.height),
    };
  }

  /** What has been drawn so far, or null if it is too small to keep. */
  function drawn({ from, word, points }: Extract<Gesture, { kind: "draw" }>, to: Point): NewItem | null {
    const { ink: color, thickness } = style;
    const box = rectBetween(from, to);
    const isBox = box.width >= MIN_DRAG && box.height >= MIN_DRAG;
    if (isMarkup(tool)) {
      const markColor = tool === "highlight" ? style.highlight : color;
      if (word >= 0) return { kind: tool, rects: markWords(words, word, nearestWord(words, to)), color: markColor, snapped: true };
      return isBox ? { kind: tool, rects: [box], color: markColor, snapped: false } : null;
    }
    switch (tool) {
      case "pen":
        return { kind: tool, points: [...points], color, thickness };
      case "rectangle":
      case "ellipse":
        return isBox ? { kind: tool, ...box, color, thickness } : null;
      case "line":
      case "arrow":
        return distance(from, to) >= MIN_DRAG ? { kind: tool, from, to, color, thickness } : null;
      default:
        return null;
    }
  }

  function cancel() {
    const current = gesture.current;
    gesture.current = null;
    setDraft(null);
    setDragging(false);
    if (current?.kind === "move" || current?.kind === "resize") editor.abandon();
  }

  function startPinch() {
    cancel();
    const [a, b] = [...touches.current.values()];
    pinch.current = { apart: distance(a, b), zoom, middle: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
  }

  function movePinch() {
    if (!pinch.current || touches.current.size < 2) return;
    const [a, b] = [...touches.current.values()];
    const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    scroller.current?.scrollBy(pinch.current.middle.x - middle.x, pinch.current.middle.y - middle.y);
    pinch.current.middle = middle;
    onZoom((pinch.current.zoom * distance(a, b)) / Math.max(pinch.current.apart, 1));
  }

  function onPointerDown(event: PointerEvent<SVGSVGElement>) {
    if (event.pointerType === "touch") {
      touches.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (touches.current.size === 2) startPinch();
    }
    if (event.button !== 0 || !event.isPrimary || pinch.current) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const from = pointOnPage(event);
    const target = event.target as Element;

    const handle = target.closest("[data-handle]")?.getAttribute("data-handle") as Handle | null | undefined;
    if (handle && editor.selected) {
      editor.settle();
      gesture.current = { kind: "resize", id: editor.selected.id, handle, from, origin: editor.selected };
      setDragging(true);
      return;
    }

    const id = Number(target.closest("[data-item]")?.getAttribute("data-item"));
    const pressed = editor.items.find((item) => item.id === id);
    const item = pressed && isGrabbable(pressed, tool) ? pressed : null;
    if (editor.editing && editor.editing.id !== item?.id) editor.closeEditing();
    editor.settle();
    if (item) {
      const wasSelected = editor.selected?.id === item.id;
      gesture.current = { kind: "move", id: item.id, from, origin: item, wasSelected, moved: false };
      editor.select(item.id);
      return;
    }
    editor.select(null);
    if (tool === "select") return;
    if (!isDrawing(tool)) {
      gesture.current = { kind: "place", from };
      return;
    }
    const word = isMarkup(tool) && isNearText(words, from) ? nearestWord(words, from) : -1;
    gesture.current = { kind: "draw", from, word, points: [from] };
    setDraft(drawn(gesture.current, from));
  }

  function onPointerMove(event: PointerEvent<SVGSVGElement>) {
    if (touches.current.has(event.pointerId)) {
      touches.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (pinch.current) return movePinch();
    }
    const current = gesture.current;
    if (!current || !event.isPrimary) return;
    const to = pointOnPage(event);
    const [dx, dy] = [to.x - current.from.x, to.y - current.from.y];
    switch (current.kind) {
      case "move":
        // A press with a slightly unsteady hand is not a drag.
        if (!current.moved && distance(to, current.from) < MIN_DRAG) return;
        current.moved = true;
        setDragging(true);
        editor.live(current.id, () => moveItemBy(current.origin, dx, dy, page));
        return;
      case "resize":
        editor.live(current.id, () => dragHandle(current.origin, current.handle, dx, dy, page));
        return;
      case "draw": {
        const { points } = current;
        if (tool === "pen" && points.length < MAX_PEN_POINTS && distance(points.at(-1)!, to) >= 1) points.push(to);
        setDraft(drawn(current, to));
      }
    }
  }

  function endTouch(event: PointerEvent<SVGSVGElement>): boolean {
    touches.current.delete(event.pointerId);
    if (!pinch.current) return false;
    if (touches.current.size === 0) pinch.current = null;
    return true;
  }

  function onPointerUp(event: PointerEvent<SVGSVGElement>) {
    if (endTouch(event)) return;
    const current = gesture.current;
    if (!current || !event.isPrimary) return;
    gesture.current = null;
    setDragging(false);
    setDraft(null);
    const to = pointOnPage(event);
    switch (current.kind) {
      case "move":
        if (current.moved) editor.settle();
        else press(current.origin, current.wasSelected);
        return;
      case "resize":
        editor.settle();
        return;
      case "place":
        if (distance(to, current.from) < MIN_DRAG * 2) onPlace(to);
        return;
      case "draw": {
        const item = drawn(current, to);
        if (item) editor.add(item, index, toolLabel(tool));
      }
    }
  }

  /** An item was pressed without dragging it. */
  function press(item: Item, wasSelected: boolean) {
    if (item.kind === "note") {
      if (editor.editing?.id === item.id) editor.closeEditing();
      else editor.openEditing(item.id);
    } else if (item.kind === "text" && wasSelected) {
      editor.openEditing(item.id);
    }
  }

  function onPointerCancel(event: PointerEvent<SVGSVGElement>) {
    if (!endTouch(event)) cancel();
  }

  return { draft, dragging, handlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel } };
}
