"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Download, FileText, FolderArchive } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropZone } from "@/components/tool/drop-zone";
import { ErrorMessage, ProgressPanel, ResultPanel } from "@/components/tool/status-panels";
import { trackToolEvent } from "@/lib/analytics/track";
import { formatFileSize } from "@/lib/format";
import { MAX_SPLIT_BYTES, partitionPdfFiles } from "@/lib/files";
import { formatPageRanges, pageRangeErrorMessage, parsePageRanges, selectedPages } from "@/lib/pdf/page-ranges";
import { planSplit, type SplitMode, type SplitPlan } from "@/lib/pdf/split-plan";
import type { SplitRun, SplitRunError } from "@/lib/browser/split-client";
import { cn } from "@/lib/utils";
import { PageGrid } from "@/components/tool/page-grid";
import { usePagePreviews } from "@/components/tool/use-page-previews";

interface Output {
  name: string;
  url: string;
  size: number;
  pageCount: number;
}

type Phase =
  | { kind: "editing" }
  | { kind: "splitting"; percent: number; outputs: number }
  | { kind: "done"; parts: Output[]; zip: Output | null; sourcePageCount: number };

/** Preview bitmap width in device pixels: a ~110 px tile at up to 2x screen density. */
const PREVIEW_WIDTH = 220;

/** Error text for a failed split: what happened and what to do next. */
function splitErrorMessage(error: SplitRunError): string {
  switch (error.reason) {
    case "encrypted":
      return "This PDF is protected with a password or permissions, so it can't be split. Remove the protection in a PDF reader, then select the file again.";
    case "invalid":
      return "This PDF can't be read. It may be damaged. Try another file.";
    case "memory":
    case "worker":
      return "Your browser ran out of memory while splitting. Try creating fewer files at once, or use a computer instead of a phone.";
    case "timeout":
      return "Splitting took too long and was stopped. The file may be damaged. Try selecting fewer pages.";
    default:
      return "Something went wrong while splitting. Your file is still here, so you can try again.";
  }
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function SplitTool() {
  const [file, setFile] = useState<File | null>(null);
  const [mode, setMode] = useState<SplitMode>("ranges");
  const [rangeText, setRangeText] = useState("");
  const [combine, setCombine] = useState(true);
  const [phase, setPhase] = useState<Phase>({ kind: "editing" });
  const [error, setError] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const run = useRef<SplitRun | null>(null);
  // Bumped by every start, cancel and start over, so a stale split never updates the UI.
  const generation = useRef(0);
  const { doc, pages, request } = usePagePreviews(file, PREVIEW_WIDTH);
  const rangeInputId = useId();
  const rangeHelpId = useId();

  // Stop a running split if the user leaves the page.
  useEffect(() => () => run.current?.cancel(), []);

  // The results' blob: URLs live exactly as long as the results are shown.
  const results = phase.kind === "done" ? phase : null;
  useEffect(() => {
    if (!results) return;
    return () => {
      for (const part of results.parts) URL.revokeObjectURL(part.url);
      if (results.zip) URL.revokeObjectURL(results.zip.url);
    };
  }, [results]);

  const pageCount = doc.status === "ready" ? doc.pageCount : 0;
  const parsed = useMemo(
    () => (pageCount > 0 ? parsePageRanges(rangeText, pageCount) : null),
    [rangeText, pageCount],
  );
  const selection = useMemo(
    () => (parsed?.ok ? selectedPages(parsed.ranges) : new Set<number>()),
    [parsed],
  );
  const plan: SplitPlan | null = useMemo(() => {
    if (!file || pageCount === 0) return null;
    if (mode === "ranges" && !parsed?.ok) return null;
    return planSplit({ mode, ranges: parsed?.ok ? parsed.ranges : [], combine, pageCount, fileName: file.name });
  }, [file, pageCount, mode, parsed, combine]);

  // Taps can arrive faster than React re-renders, so toggles read the latest text from here.
  const latestRangeText = useRef(rangeText);
  const updateRangeText = useCallback((text: string) => {
    latestRangeText.current = text;
    setRangeText(text);
  }, []);

  function selectFile(selected: File[]) {
    const { pdfs, rejected } = partitionPdfFiles(selected);
    const chosen = pdfs[0];
    if (!chosen) {
      setError(
        `${rejected.map((f) => f.name).join(", ")} ${rejected.length === 1 ? "is" : "are"} not a PDF. Choose a file that ends in .pdf.`,
      );
      return;
    }
    if (chosen.size > MAX_SPLIT_BYTES) {
      setError(
        `${chosen.name} is over ${formatFileSize(MAX_SPLIT_BYTES)}, the largest file this tool can split in a browser tab. Try a smaller file.`,
      );
      return;
    }
    setError(
      selected.length > 1
        ? `This tool splits one PDF at a time, so only ${chosen.name} was opened.`
        : null,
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
      setAnnouncement(
        `Page ${index + 1} ${adding ? "selected" : "unselected"}. ${plural(next.size, "page", "pages")} selected.`,
      );
    },
    [pageCount, updateRangeText],
  );

  function selectAll() {
    updateRangeText(pageCount > 1 ? `1-${pageCount}` : "1");
    setAnnouncement(`All ${plural(pageCount, "page", "pages")} selected.`);
  }

  function clearSelection() {
    updateRangeText("");
    setAnnouncement("No pages selected.");
  }

  async function startSplit() {
    if (!file || !plan) return;
    const token = ++generation.current;
    const outputs = plan.groups.length;
    const counts = { files: outputs, pages: pageCount };
    setError(null);
    setPhase({ kind: "splitting", percent: 0, outputs });
    setAnnouncement(`Creating ${plural(outputs, "PDF", "PDFs")}.`);
    trackToolEvent("split-pdf", "started", counts);

    // Loaded on first use: keeps the split client (and its worker) out of the initial page load.
    let runSplit: typeof import("@/lib/browser/split-client").runSplit;
    try {
      ({ runSplit } = await import("@/lib/browser/split-client"));
    } catch {
      if (generation.current !== token) return;
      setPhase({ kind: "editing" });
      trackToolEvent("split-pdf", "failed", { ...counts, reason: "load" });
      setError("The split tool could not load. Check your connection and reload the page. Your file stays on your device.");
      return;
    }
    if (generation.current !== token) return; // cancelled while loading
    const current = runSplit(file, plan.groups, {
      zipNames: plan.zipName ? plan.names : null,
      onProgress: (fraction) =>
        setPhase((p) => (p.kind === "splitting" ? { ...p, percent: fraction * 100 } : p)),
    });
    run.current = current;

    try {
      const { parts, zip, sourcePageCount } = await current.result;
      if (generation.current !== token) return;
      const done: Output[] = parts.map((blob, i) => ({
        name: plan.names[i],
        url: URL.createObjectURL(blob),
        size: blob.size,
        pageCount: plan.groups[i].length,
      }));
      const zipOutput =
        zip && plan.zipName
          ? { name: plan.zipName, url: URL.createObjectURL(zip), size: zip.size, pageCount: 0 }
          : null;
      setPhase({ kind: "done", parts: done, zip: zipOutput, sourcePageCount });
      setAnnouncement(
        outputs === 1
          ? `Split finished. Your ${done[0].pageCount}-page PDF is ready to download.`
          : `Split finished. ${outputs} PDFs are ready to download.`,
      );
      trackToolEvent("split-pdf", "completed", counts);
    } catch (e) {
      if (generation.current !== token) return;
      const failure = e as SplitRunError;
      if (failure.reason === "cancelled") return; // cancelSplit already updated the UI
      // Only the failure category is sent, never the message.
      trackToolEvent("split-pdf", "failed", { ...counts, reason: failure.reason ?? "unknown" });
      const message = splitErrorMessage(failure);
      setPhase({ kind: "editing" });
      setError(message);
      setAnnouncement(`Split failed. ${message}`);
    } finally {
      if (run.current === current) run.current = null;
    }
  }

  function cancelSplit() {
    trackToolEvent("split-pdf", "cancelled", { files: plan?.groups.length ?? 1, pages: pageCount });
    generation.current += 1;
    run.current?.cancel();
    run.current = null;
    setPhase({ kind: "editing" });
    setAnnouncement("Split cancelled. Your file and settings are still here.");
  }

  function startOver() {
    generation.current += 1;
    run.current?.cancel();
    run.current = null;
    setFile(null);
    updateRangeText("");
    setMode("ranges");
    setCombine(true);
    setError(null);
    setPhase({ kind: "editing" });
    setAnnouncement("Cleared. Select a PDF file to start again.");
  }

  const onDownload = () =>
    trackToolEvent("split-pdf", "downloaded", { files: plan?.groups.length ?? 1, pages: pageCount });

  const rangeError =
    mode === "ranges" && parsed && !parsed.ok && rangeText.trim() !== ""
      ? pageRangeErrorMessage(parsed.error, pageCount)
      : null;

  return (
    <div className="flex flex-col gap-4">
      {error && <ErrorMessage onDismiss={() => setError(null)}>{error}</ErrorMessage>}

      {phase.kind === "done" ? (
        <ResultPanel
          title={phase.parts.length === 1 ? "Your PDF is ready" : `Your ${phase.parts.length} PDFs are ready`}
          detail={
            phase.parts.length === 1
              ? `${plural(phase.parts[0].pageCount, "page", "pages")}, ${formatFileSize(phase.parts[0].size)}.`
              : `Split from a ${phase.sourcePageCount}-page PDF.`
          }
          action={<Downloads parts={phase.parts} zip={phase.zip} onDownload={onDownload} />}
          onStartOver={startOver}
        />
      ) : phase.kind === "splitting" ? (
        <ProgressPanel
          label={`Creating ${plural(phase.outputs, "PDF", "PDFs")}`}
          percent={phase.percent}
          onCancel={cancelSplit}
        />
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
                {doc.status === "ready" && ` · ${plural(doc.pageCount, "page", "pages")}`}
              </p>
            </div>
            <Button variant="outline" onClick={startOver}>
              Choose a different file
            </Button>
          </div>

          {doc.status === "error" ? (
            <ErrorMessage>
              {doc.reason === "password"
                ? "This PDF is password protected. Protected PDFs can't be split yet. Remove the password in a PDF reader, then select the file again."
                : doc.reason === "timeout"
                  ? "Opening this PDF took too long, so it was stopped. The file may be damaged. Try another file."
                  : "This file can't be read. It may be damaged. Choose a different file."}
            </ErrorMessage>
          ) : doc.status === "loading" ? (
            <p className="text-sm text-muted-foreground" role="status">
              Opening the PDF…
            </p>
          ) : (
            <>
              <fieldset className="flex flex-col gap-2">
                <legend className="mb-2 font-medium">How do you want to split it?</legend>
                <div className="grid gap-2 sm:grid-cols-2">
                  <Choice
                    name="split-mode"
                    checked={mode === "ranges"}
                    onChange={() => setMode("ranges")}
                    label="Choose pages"
                    hint="Pick pages or type ranges such as 1-3, 5"
                  />
                  <Choice
                    name="split-mode"
                    checked={mode === "every-page"}
                    onChange={() => setMode("every-page")}
                    label="Every page"
                    hint={`Save each page as its own PDF (${plural(pageCount, "file", "files")})`}
                  />
                </div>
              </fieldset>

              {mode === "ranges" && (
                <div className="flex flex-col gap-4 rounded-lg border bg-card p-4">
                  <div className="flex flex-col gap-1.5">
                    <label htmlFor={rangeInputId} className="font-medium">
                      Pages
                    </label>
                    <input
                      id={rangeInputId}
                      type="text"
                      inputMode="text"
                      autoComplete="off"
                      spellCheck={false}
                      value={rangeText}
                      onChange={(e) => updateRangeText(e.target.value)}
                      placeholder="For example 1-3, 5, 8-10"
                      aria-describedby={rangeHelpId}
                      aria-invalid={rangeError ? true : undefined}
                      // text-base keeps iOS Safari from zooming in on focus.
                      className={cn(
                        "h-11 w-full rounded-md border bg-background px-3 text-base focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none",
                        rangeError && "border-destructive",
                      )}
                    />
                    <p id={rangeHelpId} className={cn("text-sm", rangeError ? "text-destructive" : "text-muted-foreground")}>
                      {rangeError ??
                        `Separate pages and ranges with commas. "8-" means page 8 to the end. You can also select pages below.`}
                    </p>
                  </div>

                  <fieldset className="flex flex-col gap-2">
                    <legend className="mb-2 font-medium">Save as</legend>
                    <div className="grid gap-2 sm:grid-cols-2">
                      <Choice
                        name="split-combine"
                        checked={combine}
                        onChange={() => setCombine(true)}
                        label="One PDF"
                        hint="All chosen pages in one file"
                      />
                      <Choice
                        name="split-combine"
                        checked={!combine}
                        onChange={() => setCombine(false)}
                        label="One PDF per range"
                        hint='"1-3, 5" makes two files'
                      />
                    </div>
                  </fieldset>
                </div>
              )}

              <div className="flex flex-col items-center gap-2 sm:flex-row sm:justify-between">
                <p className="text-sm text-muted-foreground">
                  {plan
                    ? `Creates ${plural(plan.groups.length, "PDF", "PDFs")}${plan.zipName ? ", also as one ZIP" : ""}.`
                    : "Choose the pages you want to keep."}
                </p>
                <div className="flex w-full gap-2 sm:w-auto">
                  {mode === "ranges" && (
                    <>
                      <Button variant="ghost" onClick={selectAll}>
                        Select all
                      </Button>
                      <Button variant="ghost" onClick={clearSelection} disabled={rangeText === ""}>
                        Clear
                      </Button>
                    </>
                  )}
                  <Button size="lg" className="flex-1 sm:flex-none" disabled={!plan} onClick={startSplit}>
                    Split PDF
                  </Button>
                </div>
              </div>

              <PageGrid
                pageCount={pageCount}
                pages={pages}
                onVisible={request}
                selected={mode === "ranges" ? selection : new Set()}
                onToggle={mode === "ranges" ? toggle : undefined}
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

/** A radio button laid out as a large, tappable card. */
function Choice({
  name,
  checked,
  onChange,
  label,
  hint,
}: {
  name: string;
  checked: boolean;
  onChange: () => void;
  label: string;
  hint: string;
}) {
  return (
    <label
      className={cn(
        "flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border p-3 has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring/50",
        checked ? "border-primary bg-primary/5" : "bg-card hover:bg-accent",
      )}
    >
      <input type="radio" name={name} checked={checked} onChange={onChange} className="mt-1 size-4 accent-primary" />
      <span className="flex flex-col">
        <span className="font-medium">{label}</span>
        <span className="text-sm text-muted-foreground">{hint}</span>
      </span>
    </label>
  );
}

/** One download button for a single PDF, or a ZIP button plus a link for each PDF. */
function Downloads({ parts, zip, onDownload }: { parts: Output[]; zip: Output | null; onDownload: () => void }) {
  if (parts.length === 1) {
    return (
      <Button size="lg" asChild>
        <a href={parts[0].url} download={parts[0].name} onClick={onDownload}>
          <Download aria-hidden="true" />
          Download {parts[0].name}
        </a>
      </Button>
    );
  }
  return (
    <div className="flex w-full max-w-xl flex-col items-center gap-4">
      {zip && (
        <Button size="lg" asChild>
          <a href={zip.url} download={zip.name} onClick={onDownload}>
            <FolderArchive aria-hidden="true" />
            Download all as ZIP ({formatFileSize(zip.size)})
          </a>
        </Button>
      )}
      <ul aria-label="Split files" className="max-h-80 w-full divide-y overflow-y-auto rounded-lg border text-left">
        {parts.map((part) => (
          <li key={part.name} className="flex items-center gap-3 px-3 py-1.5">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium" title={part.name}>
                {part.name}
              </p>
              <p className="text-xs text-muted-foreground">
                {plural(part.pageCount, "page", "pages")}, {formatFileSize(part.size)}
              </p>
            </div>
            <Button variant="outline" asChild>
              <a href={part.url} download={part.name} onClick={onDownload} aria-label={`Download ${part.name}`}>
                <Download aria-hidden="true" />
                Download
              </a>
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}
