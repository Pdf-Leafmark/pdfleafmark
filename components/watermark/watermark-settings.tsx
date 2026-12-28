"use client";

import { useId, useRef, useState } from "react";
import { ImagePlus } from "lucide-react";
import { RadioPills } from "@/components/tool/radio-pills";
import { Button } from "@/components/ui/button";
import type { MarkKind } from "@/lib/analytics/events";
import { parseHexColor } from "@/lib/hex-color";
import type { WatermarkPosition } from "@/lib/pdf/watermark-layout";
import { cn } from "@/lib/utils";
import { FONT_GROUPS } from "./fonts";

const FIELD =
  "h-11 w-full rounded-md border bg-background px-3 text-base focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none";

const KINDS: readonly { value: MarkKind; label: string }[] = [
  { value: "text", label: "Text" },
  { value: "image", label: "Image" },
];

const COLORS = [
  { name: "Grey", value: "#6b7280" },
  { name: "Black", value: "#111111" },
  { name: "Red", value: "#dc2626" },
  { name: "Blue", value: "#2563eb" },
  { name: "Green", value: "#15803d" },
  { name: "White", value: "#ffffff" },
] as const;

const CELLS = [
  "Top left", "Top centre", "Top right",
  "Middle left", "Centre", "Middle right",
  "Bottom left", "Bottom centre", "Bottom right",
] as const;

export interface MarkSettings {
  kind: MarkKind;
  text: string;
  /** A name from FONT_GROUPS. */
  font: string;
  /** "#rrggbb" */
  color: string;
  /** Percentages, as shown on the sliders. */
  size: number;
  opacity: number;
  /** Degrees, anticlockwise. */
  angle: number;
  position: WatermarkPosition;
}

export const DEFAULT_SETTINGS: MarkSettings = {
  kind: "text",
  text: "CONFIDENTIAL",
  font: "Geist",
  color: COLORS[0].value,
  size: 80,
  opacity: 30,
  angle: 45,
  position: { kind: "preset", cell: 4 },
};

/** A logo usually looks best straight and small. */
const KIND_DEFAULTS: Record<MarkKind, Pick<MarkSettings, "size" | "angle">> = {
  text: { size: DEFAULT_SETTINGS.size, angle: DEFAULT_SETTINGS.angle },
  image: { size: 40, angle: 0 },
};

/** Larger watermarks are shrunk when "Repeat" is switched on, so that the pattern fits. */
const REPEAT_SIZE = 35;

interface WatermarkSettingsProps {
  settings: MarkSettings;
  onChange: (changes: Partial<MarkSettings>) => void;
  imageName: string;
  onImage: (file: File) => void;
  /** The chosen font could not be downloaded. */
  fontFailed: boolean;
}

/** Everything about the watermark itself: what it says or shows, how it looks and where it goes. */
export function WatermarkSettings({ settings, onChange, imageName, onImage, fontFailed }: WatermarkSettingsProps) {
  const { kind, position } = settings;
  const repeat = position.kind === "repeat";

  function setRepeat(on: boolean) {
    if (!on) onChange({ position: DEFAULT_SETTINGS.position });
    else onChange({ position: { kind: "repeat" }, size: Math.min(settings.size, REPEAT_SIZE) });
  }

  return (
    <>
      <RadioPills
        legend="Watermark"
        name="watermark-kind"
        options={KINDS}
        value={kind}
        onChange={(next) => onChange({ kind: next, ...KIND_DEFAULTS[next], ...(repeat && { size: REPEAT_SIZE }) })}
      />
      {kind === "text" ? (
        <>
          <TextFields settings={settings} onChange={onChange} fontFailed={fontFailed} />
          <ColorField color={settings.color} onChange={(color) => onChange({ color })} />
        </>
      ) : (
        <ImageField name={imageName} onImage={onImage} />
      )}
      <Slider label="Size" unit="%" min={10} max={100} value={settings.size} onChange={(size) => onChange({ size })} />
      <Slider
        label="Opacity"
        unit="%"
        min={5}
        max={100}
        value={settings.opacity}
        onChange={(opacity) => onChange({ opacity })}
      />
      <Slider label="Angle" unit="°" min={-90} max={90} value={settings.angle} onChange={(angle) => onChange({ angle })} />
      <fieldset>
        <legend className="mb-2 font-medium">Position</legend>
        <div className="flex items-start gap-4">
          <div className="grid shrink-0 grid-cols-3 gap-1">
            {CELLS.map((name, cell) => {
              const current = position.kind === "preset" && position.cell === cell;
              return (
                <Button
                  key={name}
                  variant="outline"
                  size="icon"
                  aria-label={name}
                  aria-pressed={current}
                  disabled={repeat}
                  onClick={() => onChange({ position: { kind: "preset", cell } })}
                  className={cn(current && "border-primary bg-primary/5")}
                >
                  <span
                    aria-hidden="true"
                    className={cn("rounded-sm", current ? "size-4 bg-primary" : "size-2.5 bg-muted-foreground/50")}
                  />
                </Button>
              );
            })}
          </div>
          <div className="flex flex-col gap-2">
            <label
              className={cn(
                "flex min-h-11 cursor-pointer items-center gap-2 self-start rounded-md border px-4 text-sm font-medium has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring/50",
                repeat ? "border-primary bg-primary/5" : "bg-card hover:bg-accent",
              )}
            >
              <input
                type="checkbox"
                checked={repeat}
                onChange={(e) => setRepeat(e.target.checked)}
                className="size-4 accent-primary"
              />
              Repeat
            </label>
            <p className="text-sm text-muted-foreground">
              {repeat ? "Covers the whole page." : "Or drag it on the page. Arrow keys work too."}
            </p>
          </div>
        </div>
      </fieldset>
    </>
  );
}

function TextFields({
  settings,
  onChange,
  fontFailed,
}: Pick<WatermarkSettingsProps, "settings" | "onChange" | "fontFailed">) {
  const textId = useId();
  const fontId = useId();
  const fontHelpId = useId();
  return (
    <>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={textId} className="font-medium">
          Text
        </label>
        <input
          id={textId}
          value={settings.text}
          onChange={(e) => onChange({ text: e.target.value })}
          maxLength={80}
          autoComplete="off"
          className={FIELD}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={fontId} className="font-medium">
          Font
        </label>
        <select
          id={fontId}
          value={settings.font}
          onChange={(e) => onChange({ font: e.target.value })}
          aria-describedby={fontHelpId}
          className={FIELD}
        >
          {FONT_GROUPS.map((group) => (
            <optgroup key={group.label} label={group.label}>
              {group.fonts.map(({ name }) => (
                <option key={name}>{name}</option>
              ))}
            </optgroup>
          ))}
        </select>
        <p id={fontHelpId} role="status" className="text-sm text-destructive empty:hidden">
          {fontFailed ? "This font could not be loaded, so a standard one is used. Check your connection or choose another." : ""}
        </p>
      </div>
    </>
  );
}

const SWATCH =
  "relative flex size-11 cursor-pointer items-center justify-center rounded-md border has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring/50";

function ColorField({ color, onChange }: { color: string; onChange: (color: string) => void }) {
  const codeId = useId();
  const errorId = useId();
  // What is being typed, until the field loses focus.
  const [draft, setDraft] = useState<string | null>(null);
  const invalid = draft !== null && parseHexColor(draft) === null;
  const isCustom = !COLORS.some(({ value }) => value === color);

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
        {COLORS.map(({ name, value }) => (
          <label key={value} title={name} className={cn(SWATCH, color === value && "border-primary bg-primary/5 ring-1 ring-primary")}>
            <input
              type="radio"
              name="watermark-color"
              aria-label={name}
              checked={color === value}
              onChange={() => pick(value)}
              className="absolute inset-0 size-full cursor-pointer opacity-0"
            />
            <Dot color={value} />
          </label>
        ))}
        <label title="Pick any colour" className={cn(SWATCH, isCustom && "border-primary bg-primary/5 ring-1 ring-primary")}>
          <input
            type="color"
            aria-label="Pick any colour"
            value={color}
            onChange={(e) => pick(e.target.value)}
            className="absolute inset-0 size-full cursor-pointer opacity-0"
          />
          {isCustom ? (
            <Dot color={color} />
          ) : (
            <span aria-hidden="true" className="size-6 rounded-full bg-[conic-gradient(red,yellow,lime,cyan,blue,magenta,red)]" />
          )}
        </label>
      </div>
      <div className="mt-3 flex items-center gap-3">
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

function ImageField({ name, onImage }: { name: string; onImage: (file: File) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <div className="flex flex-col items-start gap-1.5">
      <Button variant="outline" onClick={() => inputRef.current?.click()}>
        <ImagePlus aria-hidden="true" />
        {name ? "Choose a different image" : "Choose an image"}
      </Button>
      {/* File names are untrusted: rendered as plain text only. */}
      <p className="max-w-full text-sm wrap-anywhere text-muted-foreground">{name || "A PNG or JPG file, such as your logo."}</p>
      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,.png,.jpg,.jpeg"
        data-testid="watermark-image"
        // The visible button opens this input, so keep it out of the tab order.
        tabIndex={-1}
        aria-hidden="true"
        className="sr-only"
        onChange={(e) => {
          const file = e.target.files?.[0];
          // Reset so choosing the same file again still fires a change event.
          e.target.value = "";
          if (file) onImage(file);
        }}
      />
    </div>
  );
}

interface SliderProps {
  label: string;
  unit: string;
  min: number;
  max: number;
  value: number;
  onChange: (value: number) => void;
}

function Slider({ label, unit, min, max, value, onChange }: SliderProps) {
  const id = useId();
  return (
    <div>
      <div className="flex justify-between">
        <label htmlFor={id} className="font-medium">
          {label}
        </label>
        <output htmlFor={id} className="text-sm text-muted-foreground tabular-nums">
          {value}
          {unit}
        </output>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={5}
        value={value}
        aria-valuetext={`${value}${unit}`}
        onChange={(e) => onChange(Number(e.target.value))}
        className="block h-11 w-full cursor-pointer accent-primary"
      />
    </div>
  );
}
