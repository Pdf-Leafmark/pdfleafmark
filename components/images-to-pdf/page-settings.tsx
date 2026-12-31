"use client";

import { useId, type ReactNode } from "react";
import { Minus, Plus } from "lucide-react";
import { FIELD } from "@/components/tool/color-field";
import { RadioPills } from "@/components/tool/radio-pills";
import { Button } from "@/components/ui/button";
import {
  MAX_PER_PAGE,
  PAPER_GROUPS,
  parsePerPage,
  type Layout,
  type Margin,
  type Orientation,
  type PageSizeChoice,
} from "@/lib/pdf/images-to-pdf-plan";
import { cn } from "@/lib/utils";

export interface Settings extends Layout {
  /** As typed. `perPage` keeps the last number that can be used. */
  perPageText: string;
  quality: "original" | "small";
  output: "one" | "separate";
}

export const DEFAULT_SETTINGS: Settings = {
  size: "fit",
  orientation: "auto",
  margin: "none",
  perPage: 1,
  perPageText: "1",
  quality: "original",
  output: "one",
};

const ORIENTATIONS: readonly { value: Orientation; label: string }[] = [
  { value: "auto", label: "Auto" },
  { value: "portrait", label: "Tall" },
  { value: "landscape", label: "Wide" },
];

const MARGINS: readonly { value: Margin; label: string }[] = [
  { value: "none", label: "None" },
  { value: "small", label: "Small" },
  { value: "large", label: "Large" },
];

const QUALITIES: readonly { value: Settings["quality"]; label: string }[] = [
  { value: "original", label: "Original" },
  { value: "small", label: "Smaller file" },
];

const OUTPUTS: readonly { value: Settings["output"]; label: string }[] = [
  { value: "one", label: "One PDF" },
  { value: "separate", label: "Separate PDFs" },
];

const PILLS = "grid gap-2 [&>label]:px-2.5 [&>label]:leading-tight";
const TWO = `${PILLS} grid-cols-2`;
const THREE = `${PILLS} grid-cols-3`;

const HELP = "mt-2 text-sm text-muted-foreground";

interface PageSettingsProps {
  settings: Settings;
  onChange: (changes: Partial<Settings>) => void;
  /** False in browsers that can't save images again, where only "Original" works. */
  canShrink: boolean;
  /** The sample of the finished pages. */
  children: ReactNode;
}

export function PageSettings({ settings, onChange, canShrink, children }: PageSettingsProps) {
  const id = useId();
  const { size, orientation, margin, perPage, quality, output } = settings;
  const several = perPage > 1;
  let sizeHelp: string | null = null;
  if (several) sizeHelp = "Several images on a page need a paper size.";
  else if (size === "fit") sizeHelp = "Each page has the shape of its image.";
  return (
    <div className="flex flex-col gap-5 rounded-xl border bg-card p-4">
      {children}
      <div>
        <label htmlFor={`${id}-size`} className="mb-2 block font-medium">
          Page size
        </label>
        <select
          id={`${id}-size`}
          value={size}
          onChange={(e) => onChange({ size: e.target.value as PageSizeChoice })}
          aria-describedby={sizeHelp ? `${id}-size-help` : undefined}
          className={FIELD}
        >
          <option value="fit" disabled={several}>
            Fit to image
          </option>
          {PAPER_GROUPS.map(({ label, papers }) => (
            <optgroup key={label} label={label}>
              {papers.map((paper) => (
                <option key={paper.value} value={paper.value}>
                  {paper.label}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
        {sizeHelp && (
          <p id={`${id}-size-help`} className={HELP}>
            {sizeHelp}
          </p>
        )}
      </div>
      {size !== "fit" && (
        <RadioPills
          legend="Orientation"
          name="page-orientation"
          options={ORIENTATIONS}
          value={orientation}
          onChange={(value) => onChange({ orientation: value })}
          className={THREE}
        />
      )}
      <RadioPills
        legend="Margin"
        name="page-margin"
        options={MARGINS}
        value={margin}
        onChange={(value) => onChange({ margin: value })}
        className={THREE}
      />
      <PerPageField settings={settings} onChange={onChange} />
      <div>
        <RadioPills
          legend="Quality"
          name="image-quality"
          options={canShrink ? QUALITIES : QUALITIES.slice(0, 1)}
          value={quality}
          onChange={(value) => onChange({ quality: value })}
          className={TWO}
        />
        <p className={HELP}>
          {quality === "original" ? "Photos keep their full quality." : "Large photos are made smaller. Good for email."}
          {!canShrink && " This browser is too old to make them smaller."}
        </p>
      </div>
      <div>
        <RadioPills
          legend="Save as"
          name="pdf-output"
          options={OUTPUTS}
          value={output}
          onChange={(value) => onChange({ output: value })}
          className={TWO}
        />
        {output === "separate" && <p className={HELP}>One PDF for each page, together in a ZIP file.</p>}
      </div>
    </div>
  );
}

function PerPageField({ settings: { size, perPage, perPageText }, onChange }: Pick<PageSettingsProps, "settings" | "onChange">) {
  const id = useId();
  const invalid = parsePerPage(perPageText) === null;

  function type(text: string) {
    const typed = parsePerPage(text);
    const needsPaper = typed !== null && typed > 1 && size === "fit";
    onChange({ perPageText: text, ...(typed && { perPage: typed }), ...(needsPaper && { size: "a4" as const }) });
  }

  let help = `From 1 to ${MAX_PER_PAGE}.`;
  if (invalid) help = `Use a whole number from 1 to ${MAX_PER_PAGE}.`;
  else if (perPage > 1) help = "Arranged to show the images as large as possible.";
  return (
    <div>
      <label htmlFor={id} className="mb-2 block font-medium">
        Images per page
      </label>
      <div className="flex gap-2">
        <Button
          variant="outline"
          size="icon"
          aria-label="Fewer images per page"
          disabled={perPage <= 1}
          onClick={() => type(String(perPage - 1))}
        >
          <Minus aria-hidden="true" />
        </Button>
        <input
          id={id}
          inputMode="numeric"
          autoComplete="off"
          maxLength={3}
          value={perPageText}
          onChange={(e) => type(e.target.value)}
          aria-invalid={invalid}
          aria-describedby={`${id}-help`}
          className={cn(FIELD, "w-18 text-center aria-invalid:border-destructive")}
        />
        <Button
          variant="outline"
          size="icon"
          aria-label="More images per page"
          disabled={perPage >= MAX_PER_PAGE}
          onClick={() => type(String(perPage + 1))}
        >
          <Plus aria-hidden="true" />
        </Button>
      </div>
      <p id={`${id}-help`} role="status" className={cn(HELP, invalid && "text-destructive")}>
        {help}
      </p>
    </div>
  );
}
