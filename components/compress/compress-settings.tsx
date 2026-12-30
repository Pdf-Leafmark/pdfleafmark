"use client";

import { useId } from "react";
import { RadioPills } from "@/components/tool/radio-pills";
import { Slider } from "@/components/tool/slider";
import type { CompressLevel } from "@/lib/analytics/events";
import { MAX_TARGET_MB, MIN_TARGET_MB } from "@/lib/pdf/compress-plan";

/** The settings as shown, with the size limit as it was typed. */
export interface CompressFormState {
  level: CompressLevel;
  custom: { dpi: number; quality: number };
  targetText: string;
  grayscale: boolean;
  removeMetadata: boolean;
}

export const DEFAULT_SETTINGS: CompressFormState = {
  level: "recommended",
  custom: { dpi: 150, quality: 70 },
  targetText: "5",
  grayscale: false,
  removeMetadata: false,
};

const LEVELS: readonly { value: CompressLevel; label: string }[] = [
  { value: "light", label: "Light" },
  { value: "recommended", label: "Recommended" },
  { value: "smallest", label: "Smallest" },
  { value: "custom", label: "Custom" },
  { value: "target-size", label: "Target size" },
];

const HINTS: Record<CompressLevel, string> = {
  light: "No visible change. Saves a little.",
  recommended: "Good quality for email and screens.",
  smallest: "Smallest file. Pictures look softer.",
  custom: "Choose image quality and resolution.",
  "target-size": "Set the largest size each file may be.",
};

interface CompressSettingsProps {
  value: CompressFormState;
  onChange: (change: Partial<CompressFormState>) => void;
  /** False in browsers that can't save images again, where only "Light" works. */
  canChangeImages: boolean;
  targetInvalid: boolean;
}

export function CompressSettings({ value, onChange, canChangeImages, targetInvalid }: CompressSettingsProps) {
  const { level, custom, grayscale, removeMetadata } = value;
  return (
    <>
      <RadioPills
        legend="How small should it be?"
        name="compress-level"
        options={canChangeImages ? LEVELS : LEVELS.slice(0, 1)}
        value={level}
        onChange={(next) => onChange({ level: next })}
        // Equal widths; one for each row on phones.
        className="grid sm:grid-cols-3 lg:grid-cols-5"
      />
      <div className="flex flex-col gap-4 rounded-lg border bg-card p-4">
        <p className="text-muted-foreground">
          {canChangeImages
            ? HINTS[level]
            : "This browser is too old to make images smaller, so only Light is available. Update it for more choices."}
        </p>
        {level === "custom" && (
          <div className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
            <Slider
              label="Image quality"
              unit="%"
              min={20}
              max={95}
              value={custom.quality}
              onChange={(quality) => onChange({ custom: { ...custom, quality } })}
            />
            <Slider
              label="Image resolution"
              unit=" dpi"
              min={50}
              max={300}
              value={custom.dpi}
              onChange={(dpi) => onChange({ custom: { ...custom, dpi } })}
            />
          </div>
        )}
        {level === "target-size" && (
          <TargetField value={value.targetText} invalid={targetInvalid} onChange={(targetText) => onChange({ targetText })} />
        )}
        <fieldset>
          <legend className="mb-1 font-medium">Extras</legend>
          <div className="flex flex-col gap-x-8 sm:flex-row sm:flex-wrap">
            {canChangeImages && (
              <Extra
                label="Make images grey"
                hint="Coloured text stays coloured"
                checked={grayscale}
                onChange={(checked) => onChange({ grayscale: checked })}
              />
            )}
            <Extra
              label="Remove document details"
              hint="Title, author, dates and similar"
              checked={removeMetadata}
              onChange={(checked) => onChange({ removeMetadata: checked })}
            />
          </div>
        </fieldset>
      </div>
    </>
  );
}

function TargetField({ value, invalid, onChange }: { value: string; invalid: boolean; onChange: (text: string) => void }) {
  const inputId = useId();
  const helpId = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={inputId} className="font-medium">
        Largest size for each file, in MB
      </label>
      <input
        id={inputId}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={invalid}
        aria-describedby={helpId}
        // text-base keeps iOS Safari from zooming in on focus.
        className="h-11 w-full rounded-md border bg-background px-3 text-base focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none aria-invalid:border-destructive sm:w-40"
      />
      <p id={helpId} className={invalid ? "text-sm text-destructive" : "text-sm text-muted-foreground"}>
        {invalid
          ? `Enter a size from ${MIN_TARGET_MB} to ${MAX_TARGET_MB} MB, for example 2.5.`
          : "Keeps the best quality that fits. This can take longer."}
      </p>
    </div>
  );
}

interface ExtraProps {
  label: string;
  hint: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}

function Extra({ label, hint, checked, onChange }: ExtraProps) {
  const hintId = useId();
  return (
    <label className="flex min-h-11 cursor-pointer items-start gap-3 py-1.5">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        aria-label={label}
        aria-describedby={hintId}
        className="mt-1 size-4 shrink-0 accent-primary"
      />
      <span className="flex flex-col">
        {label}
        <span id={hintId} className="text-sm text-muted-foreground">
          {hint}
        </span>
      </span>
    </label>
  );
}
