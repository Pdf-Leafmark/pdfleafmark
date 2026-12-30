"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { DropZone } from "@/components/tool/drop-zone";
import { FileCard } from "@/components/tool/file-card";
import { ProtectedMessage, editProblem } from "@/components/tool/open-problem";
import { PageChooser, usePageChoice } from "@/components/tool/page-chooser";
import { ErrorMessage, ProgressPanel } from "@/components/tool/status-panels";
import { ToolLink } from "@/components/tool/tool-link";
import { usePagePreviews } from "@/components/tool/use-page-previews";
import { Button } from "@/components/ui/button";
import { trackToolEvent } from "@/lib/analytics/track";
import type { OcrProgress, OcrResult as OcrRunResult, OcrRunError } from "@/lib/browser/ocr-client";
import type { WorkerRun } from "@/lib/browser/worker-run";
import { MAX_OCR_BYTES, pickOnePdf } from "@/lib/files";
import { defaultLanguage, type OcrLanguageCode } from "@/lib/ocr/languages";
import { safeBaseName } from "@/lib/pdf/split-plan";
import { LanguagePicker } from "./language-picker";
import { OcrResult, type FinishedOcr } from "./ocr-result";

type Phase = { kind: "choosing" } | { kind: "running"; progress: OcrProgress } | { kind: "done"; result: FinishedOcr };

/** Preview bitmap width in device pixels: a ~110 px tile at up to 2x screen density. */
const PREVIEW_WIDTH = 220;

const pagesText = (n: number) => `${n} ${n === 1 ? "page" : "pages"}`;

/** Error text for a failed run: what happened and what to do next. */
function ocrErrorMessage(reason: string | undefined): ReactNode {
  switch (reason) {
    case "load":
      return "The text reader or a language could not be downloaded. Check your connection and try again. Your file stays on your device.";
    case "no-text":
      return (
        <>
          No text was found on these pages. Check that you chose the right language and that the pages are the right way up. You can
          turn them with our <ToolLink slug="rotate-pdf">Rotate PDF tool</ToolLink>. Handwriting usually can&apos;t be read.
        </>
      );
    case "encrypted":
      return <ProtectedMessage protection="restrictions" />;
    case "invalid":
      return "This PDF can't be read. It may be damaged. Try another file.";
    case "memory":
    case "worker":
      return "Your browser ran out of memory while reading. Try fewer pages, or use a computer instead of a phone.";
    case "timeout":
      return "Reading took too long and was stopped. Try fewer pages or fewer languages.";
    default:
      return "Something went wrong while reading. Your file is still here, so you can try again.";
  }
}

function progressLabel(progress: OcrProgress): string {
  switch (progress.step) {
    case "loading":
      return "Getting the text reader ready";
    case "reading":
      return `Reading page ${progress.page} of ${progress.total}`;
    case "saving":
      return "Adding the text to your PDF";
  }
}

export function OcrTool() {
  const [file, setFile] = useState<File | null>(null);
  const [languages, setLanguages] = useState<OcrLanguageCode[]>(["eng"]);
  const [readAll, setReadAll] = useState(false);
  const [phase, setPhase] = useState<Phase>({ kind: "choosing" });
  const [error, setError] = useState<ReactNode>(null);
  const [announcement, setAnnouncement] = useState("");
  const run = useRef<WorkerRun<OcrRunResult> | null>(null);
  // Bumped by every start, cancel and start over, so a stale run never updates the UI.
  const generation = useRef(0);
  const { doc, pages, request } = usePagePreviews(file, PREVIEW_WIDTH);

  // Stop a running job if the user leaves the page.
  useEffect(() => () => run.current?.cancel(), []);

  // The new PDF's blob: URL lives exactly as long as the result is shown.
  const resultUrl = phase.kind === "done" ? phase.result.pdf?.url : undefined;
  useEffect(() => {
    if (!resultUrl) return;
    return () => URL.revokeObjectURL(resultUrl);
  }, [resultUrl]);

  const pageCount = doc.status === "ready" ? doc.pageCount : 0;
  const choice = usePageChoice(pageCount, setAnnouncement, "All pages will be read.");

  function selectFile(files: File[]) {
    const picked = pickOnePdf(files, MAX_OCR_BYTES, "reads");
    setError(picked.error);
    if (!picked.file) return;
    setFile(picked.file);
    setLanguages([defaultLanguage(navigator.languages)]);
    setAnnouncement(`${picked.file.name} opened.`);
  }

  function fail(reason: string | undefined) {
    // Only the failure category is sent, never the message.
    trackToolEvent("ocr-pdf", "failed", { pages: pageCount, reason: reason ?? "unknown" });
    setPhase({ kind: "choosing" });
    setError(ocrErrorMessage(reason));
  }

  async function start() {
    if (!file || pageCount === 0 || choice.error || languages.length === 0) return;
    const indices = choice.indices();
    const token = ++generation.current;
    setError(null);
    setPhase({ kind: "running", progress: { step: "loading", percent: 0 } });
    setAnnouncement(`Reading ${pagesText(new Set(indices).size)}.`);
    trackToolEvent("ocr-pdf", "started", { pages: pageCount });

    // Loaded on first use: keeps pdf.js and Tesseract out of the initial page load.
    let runOcr: typeof import("@/lib/browser/ocr-client").runOcr;
    try {
      ({ runOcr } = await import("@/lib/browser/ocr-client"));
    } catch {
      if (generation.current === token) fail("load");
      return;
    }
    if (generation.current !== token) return; // cancelled while loading
    const current = runOcr(file, { indices, languages, readAll }, (progress) =>
      setPhase((p) => (p.kind === "running" ? { ...p, progress } : p)),
    );
    run.current = current;

    try {
      const { pdf, ...result } = await current.result;
      if (generation.current !== token) return;
      setPhase({
        kind: "done",
        result: {
          ...result,
          pdf: pdf && {
            url: URL.createObjectURL(pdf.blob),
            name: `${safeBaseName(file.name)}-searchable.pdf`,
            size: pdf.blob.size,
            pageCount: pdf.pageCount,
          },
        },
      });
      setAnnouncement(pdf ? "Done. Your searchable PDF and its text are ready." : "Done. These pages already have text.");
      trackToolEvent("ocr-pdf", "completed", { pages: pageCount });
    } catch (e) {
      if (generation.current !== token) return;
      const { reason } = e as Partial<OcrRunError>;
      if (reason !== "cancelled") fail(reason); // cancel already updated the UI
    } finally {
      if (run.current === current) run.current = null;
    }
  }

  function stopRun() {
    generation.current += 1;
    run.current?.cancel();
    run.current = null;
  }

  function cancel() {
    trackToolEvent("ocr-pdf", "cancelled", { pages: pageCount });
    stopRun();
    setPhase({ kind: "choosing" });
    setAnnouncement("Cancelled. Your file and choices are still here.");
  }

  function changePages() {
    setPhase({ kind: "choosing" });
    setError(null);
    setAnnouncement("Back to choosing pages.");
  }

  function startOver() {
    stopRun();
    setFile(null);
    choice.change("");
    setReadAll(false);
    setError(null);
    setPhase({ kind: "choosing" });
    setAnnouncement("Cleared. Select a PDF file to start again.");
  }

  function chooser() {
    const problem = editProblem(doc, file);
    if (problem) return <ErrorMessage>{problem}</ErrorMessage>;
    if (doc.status === "loading") {
      return (
        <p className="text-sm text-muted-foreground" role="status">
          Opening the PDF…
        </p>
      );
    }
    return (
      <>
        <LanguagePicker chosen={languages} onChange={setLanguages} />
        <PageChooser choice={choice} pageCount={pageCount} pages={pages} onVisible={request}>
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex min-h-11 flex-1 basis-72 cursor-pointer items-start gap-3 py-2 text-sm">
              <input
                type="checkbox"
                checked={readAll}
                onChange={(e) => setReadAll(e.target.checked)}
                className="mt-0.5 size-4 shrink-0 accent-primary"
              />
              <span>
                Read pages that already have text too
                <span className="block text-muted-foreground">
                  {readAll
                    ? "Words on those pages may show up twice when you search."
                    : "Normally these pages are skipped, because they are already searchable."}
                </span>
              </span>
            </label>
            <Button
              size="lg"
              className="w-full sm:w-auto"
              onClick={start}
              disabled={choice.error !== null || languages.length === 0}
            >
              Recognise text
            </Button>
          </div>
        </PageChooser>
      </>
    );
  }

  function content() {
    if (phase.kind === "running") {
      return (
        <>
          <ProgressPanel label={progressLabel(phase.progress)} percent={phase.progress.percent} onCancel={cancel} />
          <p className="text-sm text-muted-foreground">
            Long scans can take several minutes. Keep this tab open. You can use other tabs while you wait.
          </p>
        </>
      );
    }
    if (!file) return <DropZone onFiles={selectFile} buttonLabel="Select a PDF file" multiple={false} />;
    if (phase.kind === "done") {
      return (
        <OcrResult
          result={phase.result}
          fileName={file.name}
          pageCount={pageCount}
          onDownload={() => trackToolEvent("ocr-pdf", "downloaded", { pages: pageCount })}
          onChangePages={changePages}
          onStartOver={startOver}
          setError={setError}
          announce={setAnnouncement}
        />
      );
    }
    return (
      <>
        <FileCard file={file} pages={doc.status === "ready" && pagesText(pageCount)} onChooseOther={startOver} />
        {chooser()}
      </>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {error && <ErrorMessage onDismiss={() => setError(null)}>{error}</ErrorMessage>}
      {content()}
      {/* Screen-reader announcements for selection changes, progress and results. */}
      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>
    </div>
  );
}
