"use client";

import { useEffect, useId, useRef, type ReactNode, type Ref } from "react";
import { ChevronDown } from "lucide-react";
import { ColorField, FIELD } from "@/components/tool/color-field";
import { RadioPills } from "@/components/tool/radio-pills";
import { Button } from "@/components/ui/button";
import {
  FORMATS,
  MAX_CUSTOM_LENGTH,
  NUMBER_FONTS,
  fillTemplate,
  formatNumber,
  parseStart,
  type NumberFont,
  type NumberFormat,
  type NumberSection,
  type NumberStyle,
  type SectionErrors,
} from "@/lib/pdf/page-number-plan";
import { cn } from "@/lib/utils";

const STYLES: readonly { value: NumberStyle; label: string }[] = [
  { value: "decimal", label: "1, 2, 3" },
  { value: "roman-lower", label: "i, ii, iii" },
  { value: "roman-upper", label: "I, II, III" },
  { value: "letters-lower", label: "a, b, c" },
  { value: "letters-upper", label: "A, B, C" },
];

const COLORS = [
  { name: "Black", value: "#111111" },
  { name: "Grey", value: "#6b7280" },
  { name: "Red", value: "#dc2626" },
  { name: "Blue", value: "#2563eb" },
  { name: "Green", value: "#15803d" },
] as const;

export const DEFAULT_LOOK: Omit<NumberSection, "pages"> = {
  style: "decimal",
  start: "1",
  format: "number",
  custom: "Draft {n} / {total}",
  font: "Helvetica",
  color: COLORS[0].value,
  background: false,
};

/** Every format as it looks in the chosen number style. */
const formatOptions = (style: NumberStyle): { value: NumberFormat; label: string }[] => [
  ...(Object.keys(FORMATS) as (keyof typeof FORMATS)[]).map((value) => ({
    value,
    label: fillTemplate(FORMATS[value], 1, 10, style),
  })),
  { value: "custom", label: "Custom" },
];

/** The section in a few words, e.g. 'Pages 2-4 · "i" · Times'. */
function summary({ pages, style, start, format, font }: NumberSection): string {
  const first = formatNumber(parseStart(start) ?? 1, style);
  const text = format === "custom" ? "custom text" : `"${FORMATS[format].replace("{n}", first).replace("{total}", "…")}"`;
  return `Pages ${pages} · ${text} · ${font}`;
}

interface SectionCardProps {
  /** Counted from 1. */
  number: number;
  section: NumberSection;
  errors: SectionErrors;
  open: boolean;
  onToggle: () => void;
  onChange: (changes: Partial<NumberSection>) => void;
  /** Missing for the only section. */
  onRemove: (() => void) | undefined;
  /** Puts the cursor in the page field, for a section that was just added. */
  focusPages: boolean;
  pageCount: number;
}

/** A part of the document with its own numbering. Its settings can be folded away. */
export function SectionCard(props: SectionCardProps) {
  const { number, section, errors, open, onToggle, onChange, onRemove, focusPages, pageCount } = props;
  const id = useId();
  const error = errors.pages ?? errors.start ?? errors.custom;

  return (
    <section
      aria-label={`Section ${number}`}
      className={cn("rounded-xl border bg-card", open && "border-primary ring-1 ring-primary")}
    >
      <h2>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={onToggle}
          className={cn(
            "flex min-h-16 w-full cursor-pointer items-center gap-3 px-4 py-2.5 text-left focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none",
            open ? "rounded-t-xl bg-primary/5" : "rounded-xl hover:bg-accent",
          )}
        >
          {/* Only rendered after a file is opened, so this inline style never reaches the prerendered HTML (CSP style-src 'self'). */}
          <span
            aria-hidden="true"
            className="size-3.5 shrink-0 rounded-full ring-1 ring-foreground/20"
            style={{ backgroundColor: section.color }}
          />
          <span className="min-w-0 flex-1">
            <span className="block text-lg leading-tight font-semibold">Section {number}</span>
            <span className={cn("block text-sm wrap-anywhere", error ? "text-destructive" : "text-muted-foreground")}>
              {error ? `Needs a fix: ${error}` : summary(section)}
            </span>
          </span>
          <ChevronDown aria-hidden="true" className={cn("size-5 shrink-0", open && "rotate-180")} />
        </button>
      </h2>
      <div id={id} hidden={!open} className="p-4">
        {open && (
          <div className="flex flex-col gap-5">
            <SectionFields
              section={section}
              errors={errors}
              onChange={onChange}
              focusPages={focusPages}
              pagesHelp={
                onRemove || pageCount < 2
                  ? "Pages outside every section get no number."
                  : `To leave out a cover, start at page 2: ${pageCount > 2 ? `2-${pageCount}` : "2"}.`
              }
            />
            {onRemove && (
              <Button variant="outline" className="text-destructive" onClick={onRemove}>
                Remove section {number}
              </Button>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

interface SectionFieldsProps extends Pick<SectionCardProps, "section" | "errors" | "onChange" | "focusPages"> {
  pagesHelp: string;
}

function SectionFields({ section, errors, onChange, focusPages, pagesHelp }: SectionFieldsProps) {
  const id = useId();
  const pagesInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (focusPages) pagesInput.current?.focus();
  }, [focusPages]);

  return (
    <>
      <TextField
        label="Pages"
        value={section.pages}
        onChange={(pages) => onChange({ pages })}
        error={errors.pages}
        help={pagesHelp}
        placeholder="For example 5-10"
        inputRef={pagesInput}
      />
      <div>
        <div className="grid grid-cols-2 gap-3">
          <div className="flex min-w-0 flex-col gap-1.5">
            <label htmlFor={`${id}-style`} className="font-medium">
              Number style
            </label>
            <select
              id={`${id}-style`}
              value={section.style}
              onChange={(e) => onChange({ style: e.target.value as NumberStyle })}
              className={FIELD}
            >
              {STYLES.map(({ value, label }) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <div className="flex min-w-0 flex-col gap-1.5">
            <label htmlFor={`${id}-start`} className="font-medium">
              Start at
            </label>
            <input
              id={`${id}-start`}
              inputMode="numeric"
              value={section.start}
              onChange={(e) => onChange({ start: e.target.value })}
              maxLength={6}
              autoComplete="off"
              aria-invalid={errors.start !== undefined}
              aria-describedby={`${id}-start-error`}
              className={cn(FIELD, "aria-invalid:border-destructive")}
            />
          </div>
        </div>
        <p id={`${id}-start-error`} role="status" className="mt-1.5 text-sm text-destructive empty:hidden">
          {errors.start}
        </p>
      </div>
      <div className="flex flex-col gap-3">
        <RadioPills
          legend="Format"
          name={`${id}-format`}
          options={formatOptions(section.style)}
          value={section.format}
          onChange={(format) => onChange({ format })}
        />
        {section.format === "custom" && (
          <TextField
            label="Custom text"
            value={section.custom}
            onChange={(custom) => onChange({ custom })}
            error={errors.custom}
            help="{n} is the page number and {total} is the section's last number."
            maxLength={MAX_CUSTOM_LENGTH}
          />
        )}
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-font`} className="font-medium">
          Font
        </label>
        <select
          id={`${id}-font`}
          value={section.font}
          onChange={(e) => onChange({ font: e.target.value as NumberFont })}
          className={FIELD}
        >
          {NUMBER_FONTS.map((font) => (
            <option key={font}>{font}</option>
          ))}
        </select>
      </div>
      <div>
        <ColorField name={`${id}-color`} colors={COLORS} color={section.color} onChange={(color) => onChange({ color })} />
        <label className="mt-1 flex min-h-11 cursor-pointer items-center gap-2.5">
          <input
            type="checkbox"
            checked={section.background}
            onChange={(e) => onChange({ background: e.target.checked })}
            aria-describedby={`${id}-background-help`}
            className="size-4 accent-primary"
          />
          White background
        </label>
        <p id={`${id}-background-help`} className="pl-6.5 text-sm text-muted-foreground">
          Keeps the number readable over pictures.
        </p>
      </div>
    </>
  );
}

interface TextFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** What is wrong with the text, shown instead of the help. */
  error: string | undefined;
  help: ReactNode;
  placeholder?: string;
  maxLength?: number;
  inputRef?: Ref<HTMLInputElement>;
}

function TextField({ label, value, onChange, error, help, placeholder, maxLength, inputRef }: TextFieldProps) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="font-medium">
        {label}
      </label>
      <input
        ref={inputRef}
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        maxLength={maxLength}
        autoComplete="off"
        spellCheck={false}
        aria-invalid={error !== undefined}
        aria-describedby={`${id}-help`}
        className={cn(FIELD, "aria-invalid:border-destructive")}
      />
      <p id={`${id}-help`} className={cn("text-sm wrap-anywhere", error ? "text-destructive" : "text-muted-foreground")}>
        {error ?? help}
      </p>
    </div>
  );
}
