"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { DropZone } from "@/components/tool/drop-zone";
import { FileCard } from "@/components/tool/file-card";
import { ProtectedMessage, openErrorMessage } from "@/components/tool/open-problem";
import { PageChooser, usePageChoice } from "@/components/tool/page-chooser";
import { ErrorMessage, ProgressPanel } from "@/components/tool/status-panels";
import { TextResult } from "@/components/tool/text-result";
import { ToolLink } from "@/components/tool/tool-link";
import { usePagePreviews } from "@/components/tool/use-page-previews";
import { Button } from "@/components/ui/button";
import { trackToolEvent } from "@/lib/analytics/track";
import type { ExtractRun, ExtractRunError } from "@/lib/browser/extract-text-client";
import { MAX_EXTRACT_BYTES, partitionPdfFiles } from "@/lib/files";
import { formatFileSize } from "@/lib/format";
import { emptyPages, type ExtractedPage } from "@/lib/pdf/extract-text";
import { formatPageRanges } from "@/lib/pdf/page-ranges";

type Phase =
  | { kind: "choosing" }
  | { kind: "extracting"; percent: number }
  | { kind: "done"; pages: ExtractedPage[] };

/** Preview bitmap width in device pixels: a ~110 px tile at up to 2x screen density. */
const PREVIEW_WIDTH = 220;

const NO_TEXT_MESSAGE = (
  <>
    These pages have no selectable text. They are probably scans or pictures. Read them with our{" "}
    <ToolLink slug="ocr-pdf">OCR tool</ToolLink>, or choose other pages.
  </>
);

/** Error text for a failed run: what happened and what to do next. */
function extractErrorMessage(error: ExtractRunError): string {
  switch (error.reason) {
    case "encrypted":
      return "This PDF is protected, so its text can't be read. Remove the protection with our Remove password tool, then select the new file.";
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
  const [markers, setMarkers] = useState(false);
  const [phase, setPhase] = useState<Phase>({ kind: "choosing" });
  const [error, setError] = useState<ReactNode>(null);
  const [announcement, setAnnouncement] = useState("");
  const run = useRef<ExtractRun | null>(null);
  // Bumped by every start, cancel and start over, so a stale run never updates the UI.
  const generation = useRef(0);
  const { doc, pages, request } = usePagePreviews(file, PREVIEW_WIDTH);

  // Stop a running extraction if the user leaves the page.
  useEffect(() => () => run.current?.cancel(), []);

  const pageCount = doc.status === "ready" ? doc.pageCount : 0;
  const choice = usePageChoice(pageCount, setAnnouncement, "All pages will be extracted.");
  const { change: changeRange } = choice;

  const result = phase.kind === "done" ? phase.pages : null;
  const withoutText = useMemo(() => (result ? emptyPages(result) : []), [result]);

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
    changeRange("");
    setAnnouncement(`${chosen.name} opened.`);
  }

  async function extract() {
    if (!file || pageCount === 0 || choice.error) return;
    const indices = choice.indices();
    const token = ++generation.current;
    const counts = { pages: pageCount };
    setError(null);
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
    setAnnouncement("Back to choosing pages.");
  }

  function startOver() {
    stopRun();
    setFile(null);
    changeRange("");
    setMarkers(false);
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
          <FileCard
            file={file}
            pages={doc.status === "ready" && pagesText(pageCount)}
            onChooseOther={startOver}
          />

          {phase.kind === "done" ? (
            <TextResult
              tool="extract-text"
              label="Extracted text"
              pages={phase.pages}
              fileName={file.name}
              pageCount={pageCount}
              markers={markers}
              onMarkers={setMarkers}
              setError={setError}
              announce={setAnnouncement}
              actions={
                <Button variant="ghost" onClick={changePages}>
                  Change pages
                </Button>
              }
            >
              {withoutText.length > 0 && (
                <p className="rounded-lg bg-muted px-4 py-3 text-sm">
                  {withoutText.length === 1
                    ? `Page ${withoutText[0] + 1} has no selectable text. It may be a scan or a picture. `
                    : `Pages ${formatPageRanges(withoutText)} have no selectable text. They may be scans or pictures. `}
                  You can read {withoutText.length === 1 ? "it" : "them"} with our <ToolLink slug="ocr-pdf">OCR tool</ToolLink>.
                </p>
              )}
            </TextResult>
          ) : doc.status === "error" ? (
            <ErrorMessage>{openErrorMessage(doc.reason, file)}</ErrorMessage>
          ) : doc.status === "loading" ? (
            <p className="text-sm text-muted-foreground" role="status">
              Opening the PDF…
            </p>
          ) : !doc.canCopy ? (
            <ErrorMessage>
              <ProtectedMessage protection="restrictions" file={file} />
            </ErrorMessage>
          ) : (
            <PageChooser
              choice={choice}
              pageCount={pageCount}
              pages={pages}
              onVisible={request}
              action={
                <Button className="w-full sm:w-auto" onClick={extract} disabled={choice.error !== null}>
                  Extract text
                </Button>
              }
            />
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
