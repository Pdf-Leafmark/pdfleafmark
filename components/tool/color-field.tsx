"use client";

import { useId, useState } from "react";
import { parseHexColor } from "@/lib/hex-color";
import { cn } from "@/lib/utils";

/** Look of a text field or a list. */
export const FIELD =
  "h-11 w-full rounded-md border bg-background px-3 text-base focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none";

const SWATCH =
  "relative flex size-11 cursor-pointer items-center justify-center rounded-md border has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring/50";

export interface NamedColor {
  name: string;
  /** "#rrggbb" */
  value: string;
}

/** Colours for writing and drawing. */
export const INK_COLORS: readonly NamedColor[] = [
  { name: "Black", value: "#111111" },
  { name: "Red", value: "#dc2626" },
  { name: "Blue", value: "#1d4ed8" },
  { name: "Green", value: "#15803d" },
  { name: "Orange", value: "#c2410c" },
];

interface ColorFieldProps {
  /** Name of the radio group, unique on the page. */
  name: string;
  colors: readonly NamedColor[];
  color: string;
  onChange: (color: string) => void;
}

/** A few ready colours, a picker for any other, and its code. */
export function ColorField({ name: group, colors, color, onChange }: ColorFieldProps) {
  const codeId = useId();
  const errorId = useId();
  // What is being typed, until the field loses focus.
  const [draft, setDraft] = useState<string | null>(null);
  const invalid = draft !== null && parseHexColor(draft) === null;
  const isCustom = !colors.some(({ value }) => value === color);

  function pick(next: string) {
    setDraft(null);
    onChange(next);
  }

  function type(text: string) {
    setDraft(text);
    const parsed = parseHexColor(text);
    if (parsed) onChange(parsed);
  }

  return (
    <fieldset>
      <legend className="mb-2 font-medium">Colour</legend>
      <div className="flex flex-wrap gap-2">
        {colors.map(({ name, value }) => (
          <label key={value} title={name} className={cn(SWATCH, color === value && "border-primary bg-primary/5 ring-1 ring-primary")}>
            <input
              type="radio"
              name={group}
              aria-label={name}
              checked={color === value}
              onChange={() => pick(value)}
              className="absolute inset-0 size-full cursor-pointer opacity-0"
            />
            <Dot color={value} />
          </label>
        ))}
        <label className={cn(SWATCH, "w-auto gap-2 px-2 text-sm", isCustom && "border-primary bg-primary/5 ring-1 ring-primary")}>
          <input
            type="color"
            value={color}
            onChange={(e) => pick(e.target.value)}
            className="absolute inset-0 size-full cursor-pointer opacity-0"
          />
          {isCustom ? (
            <Dot color={color} />
          ) : (
            <span aria-hidden="true" className="size-6 rounded-full bg-[conic-gradient(red,yellow,lime,cyan,blue,magenta,red)]" />
          )}
          Custom colour
        </label>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <label htmlFor={codeId} className="text-sm">
          Colour code
        </label>
        <input
          id={codeId}
          value={draft ?? color}
          onChange={(e) => type(e.target.value)}
          onBlur={() => setDraft(null)}
          maxLength={7}
          autoComplete="off"
          spellCheck={false}
          aria-invalid={invalid}
          aria-describedby={errorId}
          className={cn(FIELD, "w-28 aria-invalid:border-destructive")}
        />
      </div>
      <p id={errorId} role="status" className="mt-1.5 text-sm text-destructive empty:hidden">
        {invalid ? "Use 6 numbers or letters from a to f, like #1d4ed8." : ""}
      </p>
    </fieldset>
  );
}

/** Only rendered after a file is opened, so this inline style never reaches the prerendered HTML (CSP style-src 'self'). */
const Dot = ({ color }: { color: string }) => (
  <span aria-hidden="true" className="size-6 rounded-full ring-1 ring-foreground/20" style={{ backgroundColor: color }} />
);
