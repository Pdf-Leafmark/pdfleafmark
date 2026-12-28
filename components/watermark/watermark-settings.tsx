"use client";

import { useId, useRef } from "react";
import { ImagePlus } from "lucide-react";
import { ColorField, FIELD } from "@/components/tool/color-field";
import { RadioPills } from "@/components/tool/radio-pills";
import { Slider } from "@/components/tool/slider";
import { Button } from "@/components/ui/button";
import type { MarkKind } from "@/lib/analytics/events";
import type { WatermarkPosition } from "@/lib/pdf/watermark-layout";
import { cn } from "@/lib/utils";
import { FONT_GROUPS } from "./fonts";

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
          <ColorField name="watermark-color" colors={COLORS} color={settings.color} onChange={(color) => onChange({ color })} />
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
