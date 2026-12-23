import { useId } from "react";
import { cn } from "@/lib/utils";

/** Text field for pages such as "1-3, 5", with help that turns into the error message. */
export function PageRangeField({
  value,
  onChange,
  error,
}: {
  value: string;
  onChange: (value: string) => void;
  /** What is wrong with the text, if anything. */
  error: string | null;
}) {
  const inputId = useId();
  const helpId = useId();
  return (
    <div className="flex max-w-md flex-col gap-1.5">
      <label htmlFor={inputId} className="font-medium">
        Page range
      </label>
      <input
        id={inputId}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="For example 1-3, 5"
        autoComplete="off"
        spellCheck={false}
        aria-invalid={error !== null}
        aria-describedby={helpId}
        // text-base keeps iOS Safari from zooming in on focus.
        className="h-11 rounded-md border bg-background px-3 text-base focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none aria-invalid:border-destructive"
      />
      <p id={helpId} className={cn("text-sm", error ? "text-destructive" : "text-muted-foreground")}>
        {error ?? `Separate pages and ranges with commas. "8-" means page 8 to the end.`}
      </p>
    </div>
  );
}
