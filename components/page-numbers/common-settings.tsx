"use client";

import { useId } from "react";
import { Slider } from "@/components/tool/slider";
import { Button } from "@/components/ui/button";
import type { NumberPlacement } from "@/lib/pdf/page-number-plan";
import { cn } from "@/lib/utils";

const POINTS_PER_MM = 72 / 25.4;

export interface CommonLook extends Omit<NumberPlacement, "margin"> {
  /** Space between the number and the edges of the page, in millimetres. */
  marginMm: number;
}

export const DEFAULT_COMMON: CommonLook = { edge: "bottom", side: "centre", mirror: false, size: 11, marginMm: 12 };

export const toPlacement = ({ marginMm, ...rest }: CommonLook): NumberPlacement => ({
  ...rest,
  margin: marginMm * POINTS_PER_MM,
});

const SPOTS = (["top", "bottom"] as const).flatMap((edge) =>
  (["left", "centre", "right"] as const).map((side) => ({
    edge,
    side,
    name: `${edge === "top" ? "Top" : "Bottom"} ${side}`,
  })),
);

interface CommonSettingsProps {
  settings: CommonLook;
  onChange: (changes: Partial<CommonLook>) => void;
}

/** What every section shares: where the numbers go and how large they are. */
export function CommonSettings({ settings, onChange }: CommonSettingsProps) {
  const headingId = useId();
  const mirrorHelpId = useId();
  const centred = settings.side === "centre";
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4 rounded-xl border bg-card p-4">
      <div>
        <h2 id={headingId} className="text-lg leading-tight font-semibold">
          Common settings
        </h2>
        <p className="mt-0.5 text-sm text-muted-foreground">Used for every section.</p>
      </div>
      <div className="grid grid-cols-[9.5rem_minmax(0,1fr)] gap-5">
        <fieldset>
          <legend className="mb-2 font-medium">Position</legend>
          {/* Looks like a page, with a button for each spot. */}
          <div className="grid h-48 grid-cols-3 content-between justify-items-center rounded border border-foreground/30 bg-background p-1">
            {SPOTS.map(({ edge, side, name }) => {
              const current = settings.edge === edge && settings.side === side;
              return (
                <Button
                  key={name}
                  variant="outline"
                  size="icon"
                  aria-label={name}
                  aria-pressed={current}
                  onClick={() => onChange({ edge, side })}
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
        </fieldset>
        <div className="flex min-w-0 flex-col justify-center gap-4">
          <Slider label="Size" unit=" pt" min={6} max={36} step={1} value={settings.size} onChange={(size) => onChange({ size })} />
          <Slider
            label="Margin"
            unit=" mm"
            min={5}
            max={40}
            step={1}
            value={settings.marginMm}
            onChange={(marginMm) => onChange({ marginMm })}
          />
        </div>
      </div>
      <div>
        <label className={cn("flex min-h-11 items-center gap-2.5", centred ? "text-muted-foreground" : "cursor-pointer")}>
          <input
            type="checkbox"
            checked={settings.mirror && !centred}
            disabled={centred}
            onChange={(e) => onChange({ mirror: e.target.checked })}
            aria-describedby={mirrorHelpId}
            className="size-4 accent-primary"
          />
          Mirror for double-sided printing
        </label>
        <p id={mirrorHelpId} className="pl-6.5 text-sm text-muted-foreground">
          {centred
            ? "Choose left or right to use this."
            : "Swaps sides on even pages, so the numbers stay on the outer or inner edge."}
        </p>
      </div>
    </section>
  );
}
