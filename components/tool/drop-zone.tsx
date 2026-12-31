"use client";

import { useId, useRef, useState, type DragEvent } from "react";
import { FilePlus2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface DropZoneProps {
  onFiles: (files: File[]) => void;
  /** Text on the main button, e.g. "Select PDF files". */
  buttonLabel: string;
  multiple?: boolean;
  /** File types the picker offers. */
  accept?: string;
  /** What can be dropped when it is not PDFs, in the plural, e.g. "images". */
  kind?: string;
  /** A second line under the hint. */
  note?: string;
  /** Compact version shown above a list of files that were already added. */
  compact?: boolean;
}

/**
 * Large drop target backed by a real <input type="file">, so it works with mouse, touch,
 * keyboard and screen readers. Files are only read in the browser.
 */
export function DropZone({ onFiles, buttonLabel, multiple = true, accept = "application/pdf,.pdf", kind, note, compact = false }: DropZoneProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const hintId = useId();
  const [dragging, setDragging] = useState(false);

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    const files = Array.from(event.dataTransfer.files);
    if (files.length > 0) onFiles(files);
  }

  if (compact) {
    return (
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        className={cn(
          "flex flex-col items-center justify-between gap-3 rounded-lg border border-dashed p-4 sm:flex-row",
          dragging && "border-primary bg-primary/5",
        )}
      >
        <p className="text-sm text-muted-foreground">Drop more {kind ?? "PDFs"} here, or</p>
        <Button variant="outline" onClick={() => inputRef.current?.click()}>
          <FilePlus2 aria-hidden="true" />
          {buttonLabel}
        </Button>
        <HiddenInput inputRef={inputRef} accept={accept} multiple={multiple} onFiles={onFiles} />
      </div>
    );
  }

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={handleDrop}
      className={cn(
        "flex min-h-72 flex-col items-center justify-center gap-4 rounded-xl border-2 border-dashed bg-card px-6 py-12 text-center transition-colors",
        dragging ? "border-primary bg-primary/5" : "border-border",
      )}
    >
      <FilePlus2 className="size-10 text-muted-foreground" aria-hidden="true" />
      <Button size="lg" onClick={() => inputRef.current?.click()} aria-describedby={hintId}>
        {buttonLabel}
      </Button>
      <p id={hintId} className="text-sm text-muted-foreground">
        {multiple ? `or drop ${kind ?? "PDF files"} here` : "or drop a PDF file here"}
      </p>
      {note && <p className="-mt-2 max-w-md text-sm text-muted-foreground">{note}</p>}
      <HiddenInput inputRef={inputRef} accept={accept} multiple={multiple} onFiles={onFiles} />
    </div>
  );
}

function HiddenInput({
  inputRef,
  accept,
  multiple,
  onFiles,
}: {
  inputRef: React.RefObject<HTMLInputElement | null>;
  accept: string;
  multiple: boolean;
  onFiles: (files: File[]) => void;
}) {
  return (
    <input
      ref={inputRef}
      type="file"
      accept={accept}
      multiple={multiple}
      // Visible buttons open this input, so keep it out of the tab order.
      tabIndex={-1}
      aria-hidden="true"
      className="sr-only"
      onChange={(e) => {
        const files = Array.from(e.target.files ?? []);
        // Reset so choosing the same file again still fires a change event.
        e.target.value = "";
        if (files.length > 0) onFiles(files);
      }}
    />
  );
}
