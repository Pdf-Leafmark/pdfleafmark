"use client";

import { useEffect, useRef } from "react";

interface UndoActions {
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
}

const TYPING = "textarea, select, input:not([type=radio], [type=checkbox], [type=range], [type=color])";

/** Whether keys pressed here belong to what is being typed. */
export const isTyping = (target: EventTarget | null): boolean => target instanceof Element && target.matches(TYPING);

/** Ctrl or Cmd with Z, Shift+Z or Y. Not while typing, where the browser has its own undo. */
export function useUndoKeys(active: boolean, actions: UndoActions) {
  const latest = useRef(actions);
  useEffect(() => {
    latest.current = actions;
  });
  useEffect(() => {
    if (!active) return;
    function onKeyDown(event: KeyboardEvent) {
      const key = event.key.toLowerCase();
      if (!(event.ctrlKey || event.metaKey) || event.altKey || !["z", "y"].includes(key) || isTyping(event.target)) return;
      event.preventDefault();
      const { undo, redo, canUndo, canRedo } = latest.current;
      const again = key === "y" || event.shiftKey;
      if (again && canRedo) redo();
      if (!again && canUndo) undo();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [active]);
}
