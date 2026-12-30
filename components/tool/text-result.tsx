"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Copy, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ToolSlug } from "@/lib/analytics/events";
import { trackToolEvent } from "@/lib/analytics/track";
import { joinPages, textDirection, textFileName, type ExtractedPage } from "@/lib/pdf/extract-text";

interface TextResultProps {
  tool: ToolSlug;
  /** Accessible name of the text, e.g. "Extracted text". */
  label: string;
  pages: readonly ExtractedPage[];
  /** Name of the PDF, which the text file is named after. */
  fileName: string;
  /** Pages in the PDF, for analytics. */
  pageCount: number;
  markers: boolean;
  onMarkers: (on: boolean) => void;
  setError: (message: string | null) => void;
  /** Tells screen readers what happened. */
  announce: (message: string) => void;
  /** More buttons, before the ones for copying and downloading. */
  actions?: ReactNode;
  /** Shown between the buttons and the text. */
  children?: ReactNode;
}

/** The text of a PDF, to read, copy or save as a .txt file. */
export function TextResult({
  tool,
  label,
  pages,
  fileName,
  pageCount,
  markers,
  onMarkers,
  setError,
  announce,
  actions,
  children,
}: TextResultProps) {
  const text = useMemo(() => joinPages(pages, { markers }), [pages, markers]);
  const [copied, setCopied] = useState(false);
  // Kept until the next download or leaving: revoking at once breaks Safari downloads.
  const downloadUrl = useRef<string | null>(null);

  function releaseDownload() {
    if (downloadUrl.current) URL.revokeObjectURL(downloadUrl.current);
    downloadUrl.current = null;
  }
  useEffect(() => releaseDownload, []);

  async function copyText() {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      setCopied(false);
      setError("Your browser didn't allow copying. Select the text below and copy it yourself, or download it.");
      return;
    }
    setError(null);
    setCopied(true);
    announce("Text copied.");
    // Only that a copy happened and the PDF's page-count range, never the text.
    trackToolEvent(tool, "copied", { pages: pageCount });
  }

  function downloadText() {
    releaseDownload();
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
    downloadUrl.current = url;
    const link = document.createElement("a");
    link.href = url;
    link.download = textFileName(fileName);
    link.click();
    trackToolEvent(tool, "downloaded", { pages: pageCount });
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <label className="mr-auto flex min-h-11 cursor-pointer items-center gap-3 text-sm">
          <input
            type="checkbox"
            checked={markers}
            onChange={(e) => {
              onMarkers(e.target.checked);
              setCopied(false);
            }}
            className="size-4 accent-primary"
          />
          Add page markers
        </label>
        {actions}
        <Button variant="outline" onClick={downloadText}>
          <Download aria-hidden="true" />
          Download .txt
        </Button>
        <Button onClick={copyText}>
          <Copy aria-hidden="true" />
          {copied ? "Copied" : "Copy all"}
        </Button>
      </div>
      {children}
      {/* PDF text is untrusted: a textarea can only show it as plain text. text-base stops iOS zooming in. */}
      <textarea
        readOnly
        aria-label={label}
        value={text}
        dir={textDirection(pages)}
        spellCheck={false}
        className="h-[28rem] w-full resize-y rounded-lg border bg-card p-4 text-base leading-relaxed focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
      />
    </div>
  );
}
