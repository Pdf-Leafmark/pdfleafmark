"use client";

import { useCallback, useMemo, useReducer, useState } from "react";
import {
  changedField,
  clearAnswers,
  inReadingOrder,
  isFillable,
  type Answer,
  type Answers,
  type FormField,
} from "@/lib/form/fields";
import { canRedo, canUndo, historyReducer, newHistory } from "@/lib/history";

interface FormOptions {
  fields: readonly FormField[];
  /** Tells screen readers what happened. */
  announce: (message: string) => void;
}

const NO_ANSWERS = newHistory<Answers>({});

const withAnswer = (id: string, answer: Answer) => (answers: Answers) =>
  answers[id] === answer ? answers : { ...answers, [id]: answer };

/** The answers with undo and redo, the field being filled in, and the page it is on. */
export function useFormAnswers({ fields, announce }: FormOptions) {
  const [history, dispatch] = useReducer(historyReducer<Answers>, NO_ANSWERS);
  const [page, setPage] = useState(0);
  const [currentId, setCurrentId] = useState<string | null>(null);
  /** A field that should get the focus as soon as its page is shown. */
  const [target, setTarget] = useState<string | null>(null);

  /** The fields that can be filled in, in the order they are read. */
  const stops = useMemo(() => inReadingOrder(fields.filter(isFillable)), [fields]);
  const position = stops.findIndex(({ id }) => id === currentId);
  const answers = history.value;

  const settle = () => dispatch({ type: "settle" });

  function focusOn(field: FormField | undefined) {
    if (!field) return;
    settle();
    setCurrentId(field.id);
    setPage(field.widgets[0].page);
    setTarget(field.id);
  }

  function showPage(next: number) {
    settle();
    setPage(next);
    setCurrentId(stops.find(({ widgets }) => widgets[0].page === next)?.id ?? null);
  }

  /** Undoes or redoes a step, and shows the field that it changed. */
  function step(type: "undo" | "redo") {
    const id = changedField(answers, historyReducer(history, { type }).value);
    dispatch({ type });
    const field = fields.find((candidate) => candidate.id === id);
    if (field) {
      setCurrentId(field.id);
      if (!field.widgets.some((widget) => widget.page === page)) setPage(field.widgets[0].page);
    }
    announce(type === "undo" ? "Undone." : "Redone.");
  }

  /** Starts with a new form. */
  const reset = useCallback((start: Answers) => {
    dispatch({ type: "reset", value: start });
    setPage(0);
    setCurrentId(null);
    setTarget(null);
  }, []);

  return {
    answers,
    page,
    showPage,
    stops,
    current: stops[position] ?? null,
    position,
    target,
    /** The field in `target` has the focus now. */
    arrived: () => setTarget(null),
    /** The visitor moved to a field. */
    enter(id: string) {
      if (id === currentId) return;
      settle();
      setCurrentId(id);
    },
    focusOn,
    previous: () => focusOn(stops[position - 1]),
    next: () => focusOn(stops[position + 1]),
    /** Typing: all of it becomes one undo step when the field is left. */
    type: (id: string, answer: Answer) => dispatch({ type: "live", change: withAnswer(id, answer) }),
    /** A finished answer, such as a ticked box. */
    answer: (id: string, answer: Answer) => dispatch({ type: "change", change: withAnswer(id, answer) }),
    settle,
    clearAll() {
      dispatch({ type: "change", change: (all) => clearAnswers(fields, all) });
      announce("All answers cleared. Undo brings them back.");
    },
    /** Several answers at once, as one undo step. */
    fillIn: (some: Answers) => dispatch({ type: "change", change: (all) => ({ ...all, ...some }) }),
    reset,
    undo: () => step("undo"),
    redo: () => step("redo"),
    canUndo: canUndo(history),
    canRedo: canRedo(history),
  };
}

export type FormAnswers = ReturnType<typeof useFormAnswers>;
