"use client";

import { FileWarning, Info, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { FormField } from "@/lib/form/fields";
import { TOOLS, toolHref } from "@/lib/tools";

const ANNOTATE_HREF = toolHref(TOOLS.find((tool) => tool.slug === "annotate-pdf")!);

const MAX_NAMES = 5;

/** Required fields are empty. The PDF can still be saved, because forms are often filled in by several people. */
export function MissingFields({ fields, onShow, onSaveAnyway }: { fields: readonly FormField[]; onShow: () => void; onSaveAnyway: () => void }) {
  const names = fields.slice(0, MAX_NAMES).map(({ label }) => label);
  const more = fields.length - names.length;
  return (
    <div role="alert" className="flex items-start gap-3 rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm">
      <TriangleAlert className="mt-0.5 size-5 shrink-0 text-destructive" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="font-medium">
          {fields.length === 1 ? "1 required field is empty" : `${fields.length} required fields are empty`}
        </p>
        <p className="mt-1 wrap-anywhere">
          {names.join(", ")}
          {more > 0 && ` and ${more} more`}
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button onClick={onShow}>Go to the first one</Button>
          <Button variant="outline" onClick={onSaveAnyway}>
            Save anyway
          </Button>
        </div>
      </div>
    </div>
  );
}

/** Things about this form that the visitor should know before saving. */
export function FormNotices({ calculated, signed }: { calculated: boolean; signed: boolean }) {
  if (!calculated && !signed) return null;
  return (
    <div role="note" className="flex items-start gap-3 rounded-lg border bg-muted p-4 text-sm">
      <Info className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
      <div className="flex min-w-0 flex-col gap-1">
        {calculated && <p>Some answers in this form are meant to be calculated. That doesn&apos;t happen here, so fill in the totals yourself.</p>}
        {signed && <p>This PDF already has a digital signature. A copy with changes can make that signature invalid.</p>}
      </div>
    </div>
  );
}

/** The PDF opened, but there is nothing to fill in. */
export function NoFields({ xfa }: { xfa: boolean }) {
  return (
    <div role="status" className="flex flex-col items-center gap-4 rounded-xl border bg-card px-6 py-10 text-center">
      <FileWarning className="size-10 text-muted-foreground" aria-hidden="true" />
      <div>
        <p className="text-lg font-semibold">{xfa ? "This form only works in Adobe Acrobat" : "This PDF has no fillable fields"}</p>
        <p className="mx-auto mt-1 max-w-prose text-sm text-muted-foreground">
          {xfa
            ? "It uses Adobe's own form format (XFA), which this tool can't read. Open it in Adobe Acrobat Reader, or ask for a standard PDF form."
            : "It may be a scan, or a form made for printing. You can still write on it: the Annotate tool places text and a signature anywhere on the page."}
        </p>
      </div>
      {!xfa && (
        <Button size="lg" asChild>
          <a href={ANNOTATE_HREF}>Go to Annotate PDF</a>
        </Button>
      )}
    </div>
  );
}
