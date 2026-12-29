"use client";

import { useRef } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, Eraser, Redo2, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/lib/form/date-format";
import { emptyAnswer, isFilled, missingFields, takesAnswer, type FormField } from "@/lib/form/fields";
import type { FormAnswers } from "./use-form-answers";

/** Undo, redo and clear. */
export function ActionBar({ form }: { form: FormAnswers }) {
  const empty = !form.stops.some(({ id }) => isFilled(form.answers[id]));
  return (
    <div role="group" aria-label="Changes" className="flex justify-around border-b p-1">
      <Button variant="ghost" title="Undo" aria-label="Undo" className="px-3" disabled={!form.canUndo} onClick={form.undo}>
        <Undo2 aria-hidden="true" />
      </Button>
      <Button variant="ghost" title="Redo" aria-label="Redo" className="px-3" disabled={!form.canRedo} onClick={form.redo}>
        <Redo2 aria-hidden="true" />
      </Button>
      <Button variant="ghost" className="px-3" disabled={empty} onClick={form.clearAll}>
        <Eraser aria-hidden="true" />
        Clear all
      </Button>
    </div>
  );
}

export function Progress({ form }: { form: FormAnswers }) {
  const { stops, answers } = form;
  const filled = stops.filter(({ id }) => isFilled(answers[id])).length;
  const missing = missingFields(stops, answers).length;
  const required = stops.some((field) => field.required);
  return (
    <div className="border-b p-3">
      <p className="text-sm font-semibold">
        {filled} of {stops.length} filled
      </p>
      {required && (
        <p className="text-sm text-muted-foreground">{missing > 0 ? `${missing} required left` : "All required fields are filled"}</p>
      )}
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-secondary" aria-hidden="true">
        <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${(100 * filled) / stops.length}%` }} />
      </div>
    </div>
  );
}

function hint(field: FormField): string {
  const rule = field.required ? "Required." : "Optional.";
  switch (field.type) {
    case "text":
      if (field.dateFormat) return `${rule} Date, written as ${field.dateFormat}.`;
      return field.maxLength ? `${rule} Up to ${field.maxLength} characters.` : rule;
    case "list":
      return field.multiple ? `${rule} Choose one or more. On a computer, hold Ctrl or Cmd.` : rule;
    case "dropdown":
      return field.custom ? `${rule} Choose from the list or type your own.` : rule;
    case "signature":
      return `${rule} Draw, type or use a picture.`;
    default:
      return rule;
  }
}

/** The field being filled in, help with it, and the way to the next one. */
export function CurrentField({ form }: { form: FormAnswers }) {
  const { current, position, stops, answers } = form;
  const date = current?.type === "text" && current.dateFormat ? formatDate(new Date(), current.dateFormat) : null;
  const today = date && current && takesAnswer(current, date) ? date : null;
  return (
    // Previous and Next stay put when the rest changes: at the bottom of the bar on phones, on top beside the page.
    <section aria-label="Current field" className="flex flex-col gap-2 p-3 md:flex-col-reverse md:gap-3">
      <div className="flex items-start justify-between gap-2 md:flex-col">
        {current ? (
          <div className="min-w-0">
            {/* Names come from the PDF: rendered as plain text only. */}
            <h2 className="line-clamp-2 text-sm font-semibold wrap-anywhere" title={current.label}>
              {current.label}
              {current.required && (
                <span aria-hidden="true" className="text-destructive">
                  {" *"}
                </span>
              )}
            </h2>
            <p className="text-sm text-muted-foreground">{hint(current)}</p>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">Select a field on the page, or start with the first one.</p>
        )}
        {current && (
          <div className="flex shrink-0 gap-2 empty:hidden">
            {today && (
              <Button variant="outline" className="px-3" onClick={() => form.answer(current.id, today)}>
                Today
              </Button>
            )}
            {isFilled(answers[current.id]) && (
              <Button variant="outline" className="px-3" aria-label="Clear field" onClick={() => form.answer(current.id, emptyAnswer(current))}>
                Clear
              </Button>
            )}
          </div>
        )}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Button variant="outline" className="px-2 has-[>svg]:px-2" disabled={position <= 0} onClick={form.previous}>
          <ChevronLeft aria-hidden="true" />
          Previous
        </Button>
        <Button variant="outline" className="px-2 has-[>svg]:px-2" disabled={position === stops.length - 1} onClick={form.next}>
          {position < 0 ? "Start" : "Next"}
          <ChevronRight aria-hidden="true" />
        </Button>
      </div>
    </section>
  );
}

interface AnswersFileProps {
  /** There is nothing to export. */
  empty: boolean;
  /** What came of the last import. */
  result: string | null;
  onExport: () => void;
  onImport: (file: File) => void;
}

/** Keeps the answers for another time. */
export function AnswersFile({ empty, result, onExport, onImport }: AnswersFileProps) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <details className="group border-b px-3">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between text-sm font-medium focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none [&::-webkit-details-marker]:hidden">
        Answers file
        <ChevronDown className="size-4 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden="true" />
      </summary>
      <div className="flex flex-col gap-2 pb-3">
        <p className="text-sm text-muted-foreground">
          Save your answers on this device and use them again with this form. The file isn&apos;t encrypted. Passwords and
          signatures are left out.
        </p>
        <div className="grid grid-cols-2 gap-2">
          <Button variant="outline" className="px-2" disabled={empty} onClick={onExport}>
            Export
          </Button>
          <Button variant="outline" className="px-2" onClick={() => input.current?.click()}>
            Import
          </Button>
        </div>
        <input
          ref={input}
          data-testid="answers-file"
          type="file"
          accept=".json,application/json"
          aria-label="Answers file"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) onImport(file);
            e.target.value = "";
          }}
        />
        {result && <p className="text-sm font-medium">{result}</p>}
      </div>
    </details>
  );
}

export function SaveOptions({ lock, onLock, onSave }: { lock: boolean; onLock: (lock: boolean) => void; onSave: () => void }) {
  return (
    <div className="flex flex-col gap-2 p-3">
      <label className="flex min-h-11 cursor-pointer items-start gap-3">
        <input
          type="checkbox"
          checked={lock}
          onChange={(e) => onLock(e.target.checked)}
          className="mt-0.5 size-5 shrink-0 accent-primary focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
        />
        <span className="text-sm">
          <span className="font-medium">Lock the answers</span>
          <span className="block text-muted-foreground">The fields can&apos;t be filled in again in the saved copy.</span>
        </span>
      </label>
      <Button size="lg" onClick={onSave}>
        Save PDF
      </Button>
    </div>
  );
}
