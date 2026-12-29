"use client";

import { useId, type CSSProperties, type ReactNode } from "react";
import type { StoredPicture } from "@/components/tool/use-pictures";
import {
  isFillable,
  isFilled,
  pressMargin,
  shownText,
  textSize,
  type Answer,
  type DropdownField,
  type FormField,
  type ListField,
  type TextField,
  type Widget,
} from "@/lib/form/fields";
import type { Rect } from "@/lib/pdf/annotations";
import type { Size } from "@/lib/pdf/page-geometry";
import { cn } from "@/lib/utils";

interface FieldControlProps {
  field: FormField;
  widget: Widget;
  answer: Answer | undefined;
  /** This is the field being filled in. */
  current: boolean;
  page: Size;
  /** CSS pixels for each point. */
  pixels: number;
  /** The other fields on the page, which this one must not cover. */
  neighbours: readonly Rect[];
  /** Tells the radio groups of different documents apart. */
  group: string;
  pictures: Readonly<Record<string, StoredPicture>>;
  onType: (answer: Answer) => void;
  onAnswer: (answer: Answer) => void;
  onSign: () => void;
}

/** The size of a comfortable tap target, in CSS pixels. */
const PRESS = 44;

/** iPhones zoom the whole site in when a field with smaller text gets the focus. */
const SMALLEST_TEXT = 16;

/** The real input for one place of a field, exactly over it on the page. */
export function FieldControl(props: FieldControlProps) {
  const { field, widget, answer, current, page, pixels, neighbours } = props;
  const { x, y, width, height } = widget.rect;
  const isBox = field.type === "check" || field.type === "radio";
  const fillable = isFillable(field);
  const place = {
    left: percent(x, page.width),
    top: percent(y, page.height),
    width: percent(width, page.width),
    height: percent(height, page.height),
  };
  // The page itself shows these. Screen readers can't see it.
  if (!fillable) {
    return (
      <p className="absolute" style={place}>
        <span className="sr-only">{fixedText(field, widget, answer)}</span>
      </p>
    );
  }
  const margin = isBox ? pressMargin(widget.rect, neighbours, PRESS / pixels) * pixels : 0;

  return (
    <div
      data-type={field.type}
      className={cn(
        "absolute rounded-[2px] has-[:focus-visible]:z-10 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary",
        !isBox && "border bg-primary/10",
        !isBox && "border-primary/40 focus-within:bg-background hover:bg-primary/15",
        field.required && !isFilled(answer) && !isBox && "border-destructive",
        field.required && !isFilled(answer) && isBox && "ring-1 ring-destructive",
        current && isBox && "ring-2 ring-primary",
      )}
      style={place}
    >
      {isBox ? <BoxControl {...props} margin={margin} /> : <TurnedControl {...props} />}
    </div>
  );
}

const percent = (value: number, total: number) => `${(value / total) * 100}%`;

/** What a field that can't be filled in says. */
function fixedText(field: FormField, { option, optionLabel }: Widget, answer: Answer | undefined): string {
  switch (field.type) {
    case "signature":
      return `${field.label}: ${field.signed ? "already signed" : "signature, can't be filled in"}`;
    case "check":
    case "radio":
      return `${field.label}: ${field.type === "radio" ? `${optionLabel ?? option}, ` : ""}${answer === option ? "ticked" : "not ticked"}`;
    case "list":
      return `${field.label}: ${field.options.filter(({ value }) => answer?.includes(value)).map(({ label }) => label).join(", ") || "empty"}`;
    default:
      return `${field.label}: ${shownText(field, String(answer ?? "")) || "empty"}`;
  }
}

const COVER = "absolute inset-0 size-full outline-none";

/** A checkbox or radio button. The space around it can be pressed too. */
function BoxControl({ field, widget, answer, group, margin, onAnswer }: FieldControlProps & { margin: number }) {
  const { option = "", optionLabel = option } = widget;
  const radio = field.type === "radio";
  return (
    <label className="absolute cursor-pointer" style={{ inset: -margin, padding: margin }}>
      <input
        type={radio ? "radio" : "checkbox"}
        name={radio ? `${group}-${field.id}` : undefined}
        data-field={field.id}
        aria-label={radio || field.widgets.length > 1 ? `${field.label}: ${optionLabel}` : field.label}
        required={field.required}
        checked={answer === option}
        onChange={(event) => onAnswer(event.target.checked ? option : "")}
        className="block size-full cursor-[inherit] accent-primary outline-none"
      />
    </label>
  );
}

/** Turns the input the way its text runs, which is not always upright. Signatures always are. */
function TurnedControl(props: FieldControlProps) {
  const { field, widget, pixels } = props;
  const { rect, turned } = widget;
  if (!turned || field.type === "signature") return <OtherControl {...props} />;
  const own = turned === 180 ? rect : { ...rect, width: rect.height, height: rect.width };
  return (
    <div
      className="absolute top-1/2 left-1/2"
      style={{ width: own.width * pixels, height: own.height * pixels, transform: `translate(-50%, -50%) rotate(${-turned}deg)` }}
    >
      <OtherControl {...props} widget={{ ...widget, rect: own }} />
    </div>
  );
}

function OtherControl(props: FieldControlProps) {
  const { field, answer, pictures, onSign } = props;
  switch (field.type) {
    case "signature": {
      const picture = typeof answer === "string" ? pictures[answer] : undefined;
      return (
        <button
          type="button"
          data-field={field.id}
          aria-label={`${field.label}: ${picture ? "change signature" : "add signature"}`}
          onClick={onSign}
          className={cn(COVER, "flex cursor-pointer items-center justify-center overflow-hidden text-sm font-medium text-primary")}
        >
          {picture ? (
            // A blob: URL made in this tab, which next/image cannot help with.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={picture.url} alt="" className="size-full object-contain" />
          ) : (
            "Add signature"
          )}
        </button>
      );
    }
    case "text":
      return <TextControl {...props} field={field} />;
    case "dropdown":
      return field.custom ? <ComboControl {...props} field={field} /> : <SelectControl {...props} field={field} />;
    case "list":
      return <SelectControl {...props} field={field} />;
    default:
      return null;
  }
}

/**
 * Shows text at the size it has on the page. Below the size that makes iPhones zoom in, the
 * control is laid out larger and scaled down.
 */
function Scaled({ size, children }: { size: number; children: (style: CSSProperties) => ReactNode }) {
  const scale = Math.min(1, size / SMALLEST_TEXT);
  return children({
    width: `${100 / scale}%`,
    height: `${100 / scale}%`,
    transform: `scale(${scale})`,
    fontSize: size / scale,
  });
}

/** Same letters as the saved PDF. */
const TEXT = "absolute top-0 left-0 origin-top-left bg-transparent font-[Helvetica,Arial,sans-serif] text-foreground outline-none";

function TextControl({ field, widget, answer, pixels, onType }: FieldControlProps & { field: TextField }) {
  const value = typeof answer === "string" ? answer : "";
  const boxes = field.comb && field.maxLength ? field.maxLength : null;
  const common = {
    "data-field": field.id,
    "aria-label": field.label,
    required: field.required,
    // Right-to-left scripts read correctly, and the saved PDF does the same.
    dir: "auto",
    maxLength: field.maxLength ?? undefined,
    autoComplete: "off",
    // Some browsers send what is typed to an online spelling checker.
    spellCheck: false,
    value,
  };
  return (
    <Scaled size={textSize(field, widget.rect) * pixels}>
      {(style) => {
        const align: CSSProperties = { ...style, textAlign: field.align };
        if (field.multiline) {
          return (
            <textarea {...common} onChange={(e) => onType(e.target.value)} style={align} className={cn(TEXT, "resize-none px-[0.2em] py-[0.15em] leading-[1.2]")} />
          );
        }
        return (
          <input
            {...common}
            type={field.password ? "password" : "text"}
            onChange={(e) => onType(e.target.value)}
            // The space after the last character would otherwise push the first one out of sight.
            onScroll={boxes ? (e) => void (e.currentTarget.scrollLeft = 0) : undefined}
            style={boxes ? { ...style, ...combStyle(boxes, widget.rect.width, textSize(field, widget.rect)) } : align}
            className={cn(TEXT, boxes ? "font-mono" : "px-[0.2em]")}
          />
        );
      }}
    </Scaled>
  );
}

/** Spreads the characters over the boxes. Sizes are in em, so they follow the text. */
function combStyle(boxes: number, width: number, size: number): CSSProperties {
  const box = `${width / boxes / size}em`;
  return {
    letterSpacing: `calc(${box} - 1ch)`,
    paddingLeft: `calc((${box} - 1ch) / 2)`,
    backgroundImage: "linear-gradient(90deg, transparent calc(100% - 1px), var(--ring) 0)",
    backgroundSize: `${100 / boxes}% 100%`,
  };
}

/** A list to choose from that also takes other answers. */
function ComboControl({ field, widget, answer, pixels, onType }: FieldControlProps & { field: DropdownField }) {
  const listId = useId();
  return (
    <Scaled size={textSize(field, widget.rect) * pixels}>
      {(style) => (
        <>
          <input
            type="text"
            list={listId}
            data-field={field.id}
            aria-label={field.label}
            required={field.required}
            dir="auto"
            autoComplete="off"
            spellCheck={false}
            value={shownText(field, typeof answer === "string" ? answer : "")}
            onChange={({ target }) => onType(field.options.find(({ label }) => label === target.value)?.value ?? target.value)}
            style={style}
            className={cn(TEXT, "px-[0.2em]")}
          />
          <datalist id={listId}>
            {field.options.map(({ label }, i) => (
              <option key={i} value={label} />
            ))}
          </datalist>
        </>
      )}
    </Scaled>
  );
}

function SelectControl({ field, widget, answer, pixels, onAnswer }: FieldControlProps & { field: DropdownField | ListField }) {
  // Always, because otherwise browsers select the first option when nothing is chosen.
  const multiple = field.type === "list";
  const chosen = typeof answer === "string" ? [answer] : [...(answer ?? [])];
  const known = new Set(field.options.map(({ value }) => value));
  const size = textSize({ ...field, multiline: field.type === "list" }, widget.rect);
  return (
    <Scaled size={size * pixels}>
      {(style) => (
        <select
          multiple={multiple}
          size={field.type === "list" ? Math.max(2, field.options.length) : undefined}
          data-field={field.id}
          aria-label={field.label}
          required={field.required}
          value={multiple ? chosen : (chosen[0] ?? "")}
          onChange={(event) => {
            const picked = Array.from(event.target.selectedOptions, ({ value }) => value).filter((value) => value !== "");
            if (field.type === "dropdown") onAnswer(picked[0] ?? "");
            else if (field.multiple) onAnswer(picked);
            else onAnswer(picked.length > 1 ? picked.filter((value) => !chosen.includes(value)).slice(0, 1) : picked);
          }}
          style={style}
          className={cn(TEXT, "cursor-pointer")}
        >
          {field.type === "dropdown" && <option value="">{""}</option>}
          {field.options.map(({ value, label }, i) => (
            <option key={i} value={value}>
              {label}
            </option>
          ))}
          {/* An answer that came with the PDF but is not in its own list. */}
          {chosen.filter((value) => value !== "" && !known.has(value)).map((value) => (
            <option key={`other-${value}`} value={value}>
              {value}
            </option>
          ))}
        </select>
      )}
    </Scaled>
  );
}
