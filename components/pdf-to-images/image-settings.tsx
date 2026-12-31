"use client";

import { useId } from "react";
import { FIELD } from "@/components/tool/color-field";
import { RadioPills } from "@/components/tool/radio-pills";
import { Slider } from "@/components/tool/slider";
import { CUSTOM_RANGE, type ImageFormat, type ResolutionChoice, type ResolutionPreset } from "@/lib/pdf/image-plan";
import { cn } from "@/lib/utils";

export interface Settings extends ResolutionChoice {
  format: ImageFormat;
  /** 1-100, for JPG. */
  quality: number;
  layout: "pages" | "long";
  grey: boolean;
  /** Kept while JPG is chosen, but not used. */
  transparent: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  format: "png",
  quality: 85,
  preset: "standard",
  by: "width",
  dpi: "200",
  width: "1920",
  layout: "pages",
  grey: false,
  transparent: false,
};

const FORMATS: readonly { value: ImageFormat; label: string }[] = [
  { value: "png", label: "PNG" },
  { value: "jpg", label: "JPG" },
];

const PRESETS: readonly { value: ResolutionPreset; label: string }[] = [
  { value: "screen", label: "Screen" },
  { value: "standard", label: "Standard" },
  { value: "print", label: "Print" },
  { value: "custom", label: "Custom" },
];

const LAYOUTS: readonly { value: Settings["layout"]; label: string }[] = [
  { value: "pages", label: "Image per page" },
  { value: "long", label: "Long image" },
];

/** Two pills of equal width in a row. */
const TWO_COLUMNS = "grid grid-cols-2 gap-3 [&>label]:px-2.5 [&>label]:whitespace-nowrap";

const HELP = "mt-2 text-sm text-muted-foreground";

interface ImageSettingsProps {
  settings: Settings;
  onChange: (changes: Partial<Settings>) => void;
  /** How large the images get, or null while that is not known. */
  size: string | null;
  /** True when the typed number can't be used. */
  invalid: boolean;
}

export function ImageSettings({ settings, onChange, size, invalid }: ImageSettingsProps) {
  const { format, quality, preset, layout, grey, transparent } = settings;
  const png = format === "png";
  return (
    <div className="flex flex-col gap-5 rounded-xl border bg-card p-4">
      <div>
        <RadioPills
          legend="Format"
          name="image-format"
          options={FORMATS}
          value={format}
          onChange={(value) => onChange({ format: value })}
          className={TWO_COLUMNS}
        />
        <p className={HELP}>{png ? "Sharpest for text and drawings." : "Smaller files. Best for photos and scans."}</p>
      </div>
      {!png && (
        <Slider label="JPG quality" unit="%" min={10} max={100} value={quality} onChange={(value) => onChange({ quality: value })} />
      )}
      <div>
        <RadioPills
          legend="Resolution"
          name="image-resolution"
          options={PRESETS}
          value={preset}
          onChange={(value) => onChange({ preset: value })}
          className={TWO_COLUMNS}
        />
        {preset === "custom" && <CustomResolution settings={settings} onChange={onChange} invalid={invalid} />}
        {size && <p className="mt-3 rounded-md bg-muted px-3 py-2.5 text-sm">{size}</p>}
      </div>
      <div>
        <RadioPills
          legend="Save as"
          name="image-layout"
          options={LAYOUTS}
          value={layout}
          onChange={(value) => onChange({ layout: value })}
          className={TWO_COLUMNS}
        />
        {layout === "long" && <p className={HELP}>Joins the pages from top to bottom.</p>}
      </div>
      <div>
        <Check label="Black and white" checked={grey} onChange={(value) => onChange({ grey: value })} />
        <Check
          label="Transparent background"
          help={png ? "Leaves out the white paper. Scanned pages stay white." : "Only PNG images can be transparent."}
          checked={png && transparent}
          disabled={!png}
          onChange={(value) => onChange({ transparent: value })}
        />
      </div>
    </div>
  );
}

function CustomResolution({ settings, onChange, invalid }: Pick<ImageSettingsProps, "settings" | "onChange" | "invalid">) {
  const id = useId();
  const { by } = settings;
  const { min, max } = CUSTOM_RANGE[by];
  return (
    <>
      <div className="mt-3 grid grid-cols-2 gap-3">
        <div className="flex flex-col gap-2">
          <label htmlFor={`${id}-value`} className="font-medium">
            {by === "dpi" ? "DPI" : "Width in pixels"}
          </label>
          <input
            id={`${id}-value`}
            inputMode="numeric"
            autoComplete="off"
            maxLength={5}
            value={settings[by]}
            onChange={(e) => onChange({ [by]: e.target.value })}
            aria-invalid={invalid}
            aria-describedby={`${id}-error`}
            className={cn(FIELD, "aria-invalid:border-destructive")}
          />
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor={`${id}-by`} className="font-medium">
            Set by
          </label>
          <select
            id={`${id}-by`}
            value={by}
            onChange={(e) => onChange({ by: e.target.value === "dpi" ? "dpi" : "width" })}
            className={FIELD}
          >
            <option value="dpi">DPI</option>
            <option value="width">Width</option>
          </select>
        </div>
      </div>
      <p id={`${id}-error`} role="status" className="mt-2 text-sm text-destructive empty:hidden">
        {invalid ? `Use a whole number from ${min} to ${max}.` : ""}
      </p>
    </>
  );
}

interface CheckProps {
  label: string;
  help?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}

function Check({ label, help, checked, disabled, onChange }: CheckProps) {
  const id = useId();
  return (
    <>
      <label className={cn("flex min-h-11 items-center gap-2.5", disabled ? "text-muted-foreground" : "cursor-pointer")}>
        <input
          type="checkbox"
          checked={checked}
          disabled={disabled}
          onChange={(e) => onChange(e.target.checked)}
          aria-describedby={help && `${id}-help`}
          className="size-4 accent-primary"
        />
        {label}
      </label>
      {help && (
        <p id={`${id}-help`} className="pl-6.5 text-sm text-muted-foreground">
          {help}
        </p>
      )}
    </>
  );
}
