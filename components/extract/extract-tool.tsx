"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Copy, Download, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropZone } from "@/components/tool/drop-zone";
import { PageGrid } from "@/components/tool/page-grid";
import { ErrorMessage, ProgressPanel } from "@/components/tool/status-panels";
import { usePagePreviews } from "@/components/tool/use-page-previews";
import { trackToolEvent } from "@/lib/analytics/track";
import type { ExtractRun, ExtractRunError } from "@/lib/browser/extract-text-client";
import { MAX_EXTRACT_BYTES, partitionPdfFiles } from "@/lib/files";
import { formatFileSize } from "@/lib/format";
import { emptyPages, joinPages, textDirection, textFileName, type ExtractedPage } from "@/lib/pdf/extract-text";
import {
  formatPageRanges,
  pageRangeErrorMessage,
  parsePageRanges,
  rangeIndices,
  selectedPages,
} from "@/lib/pdf/page-ranges";
import { cn } from "@/lib/utils";

type Phase =
  | { kind: "choosing" }
  | { kind: "extracting"; percent: number }
  | { kind: "done"; pages: ExtractedPage[] };

/** Preview bitmap width in device pixels: a ~110 px tile at up to 2x screen density. */
const PREVIEW_WIDTH = 220;

const NO_TEXT_MESSAGE =
  "These pages have no selectable text. They are probably scans or pictures, which this tool can't read. Choose other pages, or try a PDF where you can select the words.";

/** Error text for a failed run: what happened and what to do next. */
function extractErrorMessage(error: ExtractRunError): string {
  switch (error.reason) {
    case "encrypted":
      return "This PDF is protected, so its text can't be read. Remove the protection in a PDF reader, then select the file again.";
    case "invalid":
      return "This PDF can't be read. It may be damaged. Try another file.";
    case "memory":
      return "Your browser ran out of memory while reading the text. Try fewer pages, or use a computer instead of a phone.";
    case "timeout":
      return "Reading the text took too long and was stopped. Try fewer pages, or another file.";
    default:
      return "Something went wrong while reading the text. Your file is still here, so you can try again.";
  }
}

const pagesText = (n: number) => `${n} ${n === 1 ? "page" : "pages"}`;

export function ExtractTool() {
  const [file, setFile] = useState<File | null>(null);
  const [rangeText, setRangeText] = useState("");
  const [markers, setMarkers] = useState(false);
  const [phase, setPhase] = useState<Phase>({ kind: "choosing" });
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const run = useRef<ExtractRun | null>(null);
  // Bumped by every start, cancel and start over, so a stale run never updates the UI.
  const generation = useRef(0);
  const downloadUrl = useRef<string | null>(null);
  const { doc, pages, request } = usePagePreviews(file, PREVIEW_WIDTH);
  const rangeInputId = useId();
  const rangeHelpId = useId();

  const releaseDownload = useCallback(() => {
    if (downloadUrl.current) URL.revokeObjectURL(downloadUrl.current);
    downloadUrl.current = null;
  }, []);

  // Stop a running extraction and free the download if the user leaves the page.
  useEffect(
    () => () => {
      run.current?.cancel();
      releaseDownload();
    },
    [releaseDownload],
  );

  const pageCount = doc.status === "ready" ? doc.pageCount : 0;
  const everyPage = rangeText.trim() === "";
  const parsed = useMemo(
    () => (pageCount > 0 && !everyPage ? parsePageRanges(rangeText, pageCount) : null),
    [rangeText, everyPage, pageCount],
  );
  const selection = useMemo(() => (parsed?.ok ? selectedPages(parsed.ranges) : new Set<number>()), [parsed]);
  const rangeError = parsed && !parsed.ok ? pageRangeErrorMessage(parsed.error, pageCount) : null;

  const result = phase.kind === "done" ? phase.pages : null;
  const text = useMemo(() => (result ? joinPages(result, { markers }) : ""), [result, markers]);
  const withoutText = useMemo(() => (result ? emptyPages(result) : []), [result]);

  // Taps can arrive faster than React re-renders, so toggles read the latest text from here.
  const latestRangeText = useRef(rangeText);
  const updateRangeText = useCallback((value: string) => {
    latestRangeText.current = value;
    setRangeText(value);
  }, []);

  function selectFile(chosenFiles: File[]) {
    const { pdfs, rejected } = partitionPdfFiles(chosenFiles);
    const chosen = pdfs[0];
    if (!chosen) {
      setError(
        `${rejected.map((f) => f.name).join(", ")} ${rejected.length === 1 ? "is" : "are"} not a PDF. Choose a file that ends in .pdf.`,
      );
      return;
    }
    if (chosen.size > MAX_EXTRACT_BYTES) {
      setError(
        `${chosen.name} is over ${formatFileSize(MAX_EXTRACT_BYTES)}, the largest file this tool can open in a browser tab. Try a smaller file.`,
      );
      return;
    }
    setError(
      chosenFiles.length > 1 ? `This tool reads one PDF at a time, so only ${chosen.name} was opened.` : null,
    );
    setFile(chosen);
    updateRangeText("");
    setAnnouncement(`${chosen.name} opened.`);
  }

  const toggle = useCallback(
    (index: number) => {
      const current = parsePageRanges(latestRangeText.current, pageCount);
      const next = current.ok ? selectedPages(current.ranges) : new Set<number>();
      const adding = !next.has(index);
      if (adding) next.add(index);
      else next.delete(index);
      updateRangeText(formatPageRanges(next));
      setAnnouncement(`Page ${index + 1} ${adding ? "selected" : "unselected"}. ${pagesText(next.size)} selected.`);
    },
    [pageCount, updateRangeText],
  );

  function selectAll() {
    updateRangeText(pageCount > 1 ? `1-${pageCount}` : "1");
    setAnnouncement(`All ${pagesText(pageCount)} selected.`);
  }

  function clearSelection() {
    updateRangeText("");
    setAnnouncement("Selection cleared. All pages will be extracted.");
  }

  async function extract() {
    if (!file || pageCount === 0 || rangeError) return;
    const indices = parsed?.ok
      ? parsed.ranges.flatMap(rangeIndices)
      : rangeIndices({ start: 0, end: pageCount - 1 });
    const token = ++generation.current;
    const counts = { pages: pageCount };
    setError(null);
    setCopied(false);
    setPhase({ kind: "extracting", percent: 0 });
    setAnnouncement(`Reading the text of ${pagesText(indices.length)}.`);
    trackToolEvent("extract-text", "started", counts);

    // Loaded on first use: keeps the extraction code out of the initial page load.
    let runExtract: typeof import("@/lib/browser/extract-text-client").runExtract;
    try {
      ({ runExtract } = await import("@/lib/browser/extract-text-client"));
    } catch {
      if (generation.current !== token) return;
      setPhase({ kind: "choosing" });
      trackToolEvent("extract-text", "failed", { ...counts, reason: "load" });
      setError("The extract tool could not load. Check your connection and reload the page. Your file stays on your device.");
      return;
    }
    if (generation.current !== token) return; // cancelled while loading
    const current = runExtract(file, indices, {
      onProgress: (fraction) => setPhase((p) => (p.kind === "extracting" ? { ...p, percent: fraction * 100 } : p)),
    });
    run.current = current;

    try {
      const extracted = await current.result;
      if (generation.current !== token) return;
      if (extracted.every((page) => page.text === "")) {
        setPhase({ kind: "choosing" });
        trackToolEvent("extract-text", "failed", { ...counts, reason: "no-text" });
        setError(NO_TEXT_MESSAGE);
        return;
      }
      setPhase({ kind: "done", pages: extracted });
      setAnnouncement(`Done. The text of ${pagesText(extracted.length)} is ready to copy or download.`);
      trackToolEvent("extract-text", "completed", counts);
    } catch (e) {
      if (generation.current !== token) return;
      const failure = e as ExtractRunError;
      if (failure.reason === "cancelled") return; // cancelExtract already updated the UI
      // Only the failure category is sent, never the message.
      trackToolEvent("extract-text", "failed", { ...counts, reason: failure.reason ?? "unknown" });
      setPhase({ kind: "choosing" });
      setError(extractErrorMessage(failure));
    } finally {
      if (run.current === current) run.current = null;
    }
  }

  function stopRun() {
    generation.current += 1;
    run.current?.cancel();
    run.current = null;
  }

  function cancelExtract() {
    trackToolEvent("extract-text", "cancelled", { pages: pageCount });
    stopRun();
    setPhase({ kind: "choosing" });
    setAnnouncement("Cancelled. Your file and page choice are still here.");
  }

  function changePages() {
    setPhase({ kind: "choosing" });
    setError(null);
    setCopied(false);
    setAnnouncement("Back to choosing pages.");
  }

  function toggleMarkers() {
    setMarkers((on) => !on);
    setCopied(false);
  }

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
    setAnnouncement("Text copied.");
    // Only that a copy happened and the PDF's page-count range, never the text.
    trackToolEvent("extract-text", "copied", { pages: pageCount });
  }

  function downloadText() {
    if (!file) return;
    releaseDownload();
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
    // Kept until the next download, Start over or leaving: revoking at once breaks Safari downloads.
    downloadUrl.current = url;
    const link = document.createElement("a");
    link.href = url;
    link.download = textFileName(file.name);
    link.click();
    trackToolEvent("extract-text", "downloaded", { pages: pageCount });
  }

  function startOver() {
    stopRun();
    releaseDownload();
    setFile(null);
    updateRangeText("");
    setMarkers(false);
    setCopied(false);
    setError(null);
    setPhase({ kind: "choosing" });
    setAnnouncement("Cleared. Select a PDF file to start again.");
  }

  return (
    <div className="flex flex-col gap-4">
      {error && <ErrorMessage onDismiss={() => setError(null)}>{error}</ErrorMessage>}

      {phase.kind === "extracting" ? (
        <ProgressPanel label="Reading the text" percent={phase.percent} onCancel={cancelExtract} />
      ) : !file ? (
        <DropZone onFiles={selectFile} buttonLabel="Select a PDF file" multiple={false} />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3 rounded-lg border bg-card p-3">
            <FileText className="size-6 shrink-0 text-muted-foreground" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              {/* File names are untrusted: rendered as plain text only. */}
              <p className="truncate text-sm font-medium" title={file.name}>
                {file.name}
              </p>
              <p className="text-xs text-muted-foreground">
                {formatFileSize(file.size)}
                {doc.status === "ready" && ` · ${pagesText(pageCount)}`}
              </p>
            </div>
            <Button variant="outline" onClick={startOver}>
              Choose a different file
            </Button>
          </div>

          {phase.kind === "done" ? (
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <label className="mr-auto flex min-h-11 cursor-pointer items-center gap-3 text-sm">
                  <input type="checkbox" checked={markers} onChange={toggleMarkers} className="size-4 accent-primary" />
                  Add page markers
                </label>
                <Button variant="ghost" onClick={changePages}>
                  Change pages
                </Button>
                <Button variant="outline" onClick={downloadText}>
                  <Download aria-hidden="true" />
                  Download .txt
                </Button>
                <Button onClick={copyText}>
                  <Copy aria-hidden="true" />
                  {copied ? "Copied" : "Copy all"}
                </Button>
              </div>
              {withoutText.length > 0 && (
                <p className="rounded-lg bg-muted px-4 py-3 text-sm">
                  {withoutText.length === 1
                    ? `Page ${withoutText[0] + 1} has no selectable text. It may be a scan or a picture.`
                    : `Pages ${formatPageRanges(withoutText)} have no selectable text. They may be scans or pictures.`}
                </p>
              )}
              {/* PDF text is untrusted: a textarea can only show it as plain text. text-base stops iOS zooming in. */}
              <textarea
                readOnly
                aria-label="Extracted text"
                value={text}
                dir={textDirection(phase.pages)}
                spellCheck={false}
                className="h-[28rem] w-full resize-y rounded-lg border bg-card p-4 text-base leading-relaxed focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
              />
            </div>
          ) : doc.status === "error" ? (
            <ErrorMessage>
              {doc.reason === "password"
                ? "This PDF is password protected. Protected PDFs can't be read yet. Remove the password in a PDF reader, then select the file again."
                : doc.reason === "timeout"
                  ? "Opening this PDF took too long, so it was stopped. The file may be damaged. Try another file."
                  : "This file can't be read. It may be damaged. Choose a different file."}
            </ErrorMessage>
          ) : doc.status === "loading" ? (
            <p className="text-sm text-muted-foreground" role="status">
              Opening the PDF…
            </p>
          ) : !doc.canCopy ? (
            <ErrorMessage>
              This PDF&apos;s settings don&apos;t allow its text to be copied. Ask the person who made it for a version
              that does, or choose a different file.
            </ErrorMessage>
          ) : (
            <>
              <div className="flex flex-col gap-1.5">
                <label htmlFor={rangeInputId} className="font-medium">
                  Pages
                </label>
                <div className="flex flex-wrap gap-2">
                  <input
                    id={rangeInputId}
                    type="text"
                    autoComplete="off"
                    spellCheck={false}
                    value={rangeText}
                    onChange={(e) => updateRangeText(e.target.value)}
                    placeholder="All pages, or for example 1-3, 5"
                    aria-describedby={rangeHelpId}
                    aria-invalid={rangeError ? true : undefined}
                    // text-base keeps iOS Safari from zooming in on focus.
                    className={cn(
                      "h-11 min-w-0 flex-1 basis-64 rounded-md border bg-background px-3 text-base focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none",
                      rangeError && "border-destructive",
                    )}
                  />
                  <Button variant="ghost" onClick={selectAll}>
                    Select all
                  </Button>
                  <Button variant="ghost" onClick={clearSelection} disabled={rangeText === ""}>
                    Clear
                  </Button>
                  <Button className="w-full sm:w-auto" onClick={extract} disabled={rangeError !== null}>
                    Extract text
                  </Button>
                </div>
                <p id={rangeHelpId} className={cn("text-sm", rangeError ? "text-destructive" : "text-muted-foreground")}>
                  {rangeError ?? "Leave this empty for every page, type pages, or select them below."}
                </p>
              </div>
              <PageGrid
                pageCount={pageCount}
                pages={pages}
                onVisible={request}
                selected={selection}
                onToggle={toggle}
              />
            </>
          )}
        </>
      )}

      {/* Screen-reader announcements for selection changes, progress and results. */}
      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>
    </div>
  );
}
