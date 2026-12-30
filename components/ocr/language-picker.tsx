"use client";

import { useId } from "react";
import { OCR_LANGUAGES, downloadMegabytes, toggleLanguage, type OcrLanguageCode } from "@/lib/ocr/languages";
import { cn } from "@/lib/utils";

/** The languages of the document, all visible at once. More than one can be chosen. */
export function LanguagePicker({
  chosen,
  onChange,
}: {
  chosen: readonly OcrLanguageCode[];
  onChange: (languages: OcrLanguageCode[]) => void;
}) {
  const helpId = useId();
  return (
    <fieldset aria-describedby={helpId}>
      <legend className="mb-2 font-medium">Languages in the document</legend>
      <div className="flex flex-wrap gap-2">
        {OCR_LANGUAGES.map(({ code, name }) => {
          const checked = chosen.includes(code);
          return (
            <label
              key={code}
              className={cn(
                "flex min-h-11 cursor-pointer items-center gap-2 rounded-md border px-4 text-sm font-medium has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring/50",
                checked ? "border-primary bg-primary/5" : "bg-card hover:bg-accent",
              )}
            >
              <input
                type="checkbox"
                checked={checked}
                onChange={() => onChange(toggleLanguage(chosen, code))}
                className="size-4 accent-primary"
              />
              {name}
            </label>
          );
        })}
      </div>
      <p id={helpId} className={cn("mt-2 text-sm", chosen.length === 0 ? "text-destructive" : "text-muted-foreground")}>
        {chosen.length === 0
          ? "Choose at least one language."
          : `Choose only the ones you need, because each one can make reading slower. Your browser downloads about ${downloadMegabytes(chosen)} MB from this site to read them.`}
      </p>
    </fieldset>
  );
}
