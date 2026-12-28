"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Download } from "lucide-react";
import { ProtectedMessage } from "@/components/tool/open-problem";
import { ProgressPanel, ResultPanel } from "@/components/tool/status-panels";
import { Button } from "@/components/ui/button";
import type { AnnotationKind, MarkKind, ToolSlug } from "@/lib/analytics/events";
import { trackToolEvent } from "@/lib/analytics/track";
import { formatFileSize } from "@/lib/format";

/** Saving one edited PDF in a Web Worker, shared by the tools that change a single file. */

type SavePhase =
  | { kind: "editing" }
  | { kind: "saving"; percent: number }
  | { kind: "done"; name: string; url: string; size: number; pageCount: number };

interface PdfRun {
  /** Rejects with an error that has a `reason` (see RunFailure in lib/browser/worker-run.ts). */
  result: Promise<{ blob: Blob; pageCount: number }>;
  cancel: () => void;
}

interface SaveJob {
  /** Download name of the new PDF. */
  name: string;
  /** Pages in the new PDF. Left out when they are only known afterwards. */
  pages?: number;
  /** Watermark only: whether it is text or an image, for analytics. */
  mark?: MarkKind;
  /** Annotate only: the types of annotation in the PDF, for analytics. */
  kinds?: readonly AnnotationKind[];
  /** Loads the tool's client on first use, which keeps it (and its worker) out of the initial page load. */
  load: () => Promise<(onProgress: (fraction: number) => void) => PdfRun>;
}

interface SaveRunOptions {
  tool: ToolSlug;
  /** The tool's name inside a sentence, e.g. "organize". */
  toolName: string;
  setError: (message: ReactNode) => void;
  /** Tells screen readers what happened. */
  announce: (message: string) => void;
  /** Texts for a tool that does not edit pages. */
  wording?: SaveWording;
  /** Return true for a failure that the tool shows itself. It is still counted. */
  onFailure?: (reason: string | undefined) => boolean;
}

interface SaveWording {
  /** Announced when a run starts, fails or is cancelled. */
  started: string;
  failed: string;
  cancelled: string;
  /** Titles of the progress bar and the result. */
  progress: string;
  done: string;
  error: (reason: string | undefined) => string;
}

const pagesText = (n: number) => `${n} ${n === 1 ? "page" : "pages"}`;

/** Error text for a failed save: what happened and what to do next. */
function saveErrorMessage(reason: string | undefined): string {
  switch (reason) {
    case "encrypted":
      return "This PDF has restrictions that stop it from being changed.";
    case "invalid":
      return "This PDF can't be read. It may be damaged. Try another file.";
    case "image":
      return "An image can't be used. Remove it or choose another PNG or JPG file.";
    case "memory":
    case "worker":
      return "Your browser ran out of memory while saving. Try a smaller file, or use a computer instead of a phone.";
    case "timeout":
      return "Saving took too long and was stopped. The file may be damaged. Try another file.";
    default:
      return "Something went wrong while saving. Your file and changes are still here, so you can try again.";
  }
}

export function useSaveRun({ tool, toolName, setError, announce, wording, onFailure }: SaveRunOptions) {
  const [phase, setPhase] = useState<SavePhase>({ kind: "editing" });
  const run = useRef<PdfRun | null>(null);
  // What analytics is told about the current job.
  const jobCounts = useRef<Pick<SaveJob, "pages" | "mark" | "kinds">>({});
  // Bumped by every save, cancel and start over, so a stale save never updates the UI.
  const generation = useRef(0);

  // Stop a running save if the user leaves the page.
  useEffect(() => () => run.current?.cancel(), []);

  // The result's blob: URL lives exactly as long as the result is shown.
  const resultUrl = phase.kind === "done" ? phase.url : null;
  useEffect(() => {
    if (!resultUrl) return;
    return () => URL.revokeObjectURL(resultUrl);
  }, [resultUrl]);

  async function start({ name, pages, mark, kinds, load }: SaveJob) {
    const token = ++generation.current;
    const counts = { pages, mark, kinds };
    jobCounts.current = counts;
    setError(null);
    setPhase({ kind: "saving", percent: 0 });
    announce(wording?.started ?? `Saving your ${pagesText(pages ?? 0)} PDF.`);
    trackToolEvent(tool, "started", counts);

    let begin: Awaited<ReturnType<SaveJob["load"]>>;
    try {
      begin = await load();
    } catch {
      if (generation.current !== token) return;
      setPhase({ kind: "editing" });
      trackToolEvent(tool, "failed", { ...counts, reason: "load" });
      setError(`The ${toolName} tool could not load. Check your connection and reload the page. Your file stays on your device.`);
      return;
    }
    if (generation.current !== token) return; // cancelled while loading
    const current = begin((fraction) =>
      setPhase((p) => (p.kind === "saving" ? { ...p, percent: fraction * 100 } : p)),
    );
    run.current = current;

    try {
      const { blob, pageCount } = await current.result;
      if (generation.current !== token) return;
      jobCounts.current = { ...counts, pages: pages ?? pageCount };
      setPhase({ kind: "done", name, url: URL.createObjectURL(blob), size: blob.size, pageCount });
      announce(`Done. Your ${pagesText(pageCount)} PDF is ready to download.`);
      trackToolEvent(tool, "completed", jobCounts.current);
    } catch (e) {
      if (generation.current !== token) return;
      const { reason } = e as { reason?: string };
      if (reason === "cancelled") return; // cancel already updated the UI
      // Only the failure category is sent, never the message.
      trackToolEvent(tool, "failed", { ...counts, reason: reason ?? "unknown" });
      setPhase({ kind: "editing" });
      if (onFailure?.(reason)) return;
      const message = (wording?.error ?? saveErrorMessage)(reason);
      setError(!wording && reason === "encrypted" ? <ProtectedMessage protection="restrictions" /> : message);
      announce(`${wording?.failed ?? "Saving failed."} ${message}`);
    } finally {
      if (run.current === current) run.current = null;
    }
  }

  /** Stops any save and goes back to editing, without a message. For "Start over". */
  function reset() {
    generation.current += 1;
    run.current?.cancel();
    run.current = null;
    setPhase({ kind: "editing" });
  }

  function cancel() {
    trackToolEvent(tool, "cancelled", jobCounts.current);
    reset();
    announce(wording?.cancelled ?? "Saving cancelled. Your file and changes are still here.");
  }

  function keepEditing() {
    setPhase({ kind: "editing" });
    announce("Back to editing. Your changes are still here.");
  }

  const onDownload = () => trackToolEvent(tool, "downloaded", jobCounts.current);

  return { phase, start, reset, cancel, keepEditing, onDownload, wording };
}

/** Progress while saving, then the download. Shows nothing while editing. */
export function SavePanel({ save, onStartOver }: { save: ReturnType<typeof useSaveRun>; onStartOver: () => void }) {
  const { phase, wording } = save;
  if (phase.kind === "editing") return null;
  if (phase.kind === "saving") {
    return <ProgressPanel label={wording?.progress ?? "Saving your PDF"} percent={phase.percent} onCancel={save.cancel} />;
  }
  return (
    <ResultPanel
      title={wording?.done ?? "Your PDF is ready"}
      detail={`${pagesText(phase.pageCount)}, ${formatFileSize(phase.size)}.`}
      action={
        <div className="flex flex-col items-center gap-2">
          <Button size="lg" asChild>
            <a href={phase.url} download={phase.name} onClick={save.onDownload}>
              <Download aria-hidden="true" />
              Download {phase.name}
            </a>
          </Button>
          {!wording && (
            <Button variant="outline" onClick={save.keepEditing}>
              Keep editing
            </Button>
          )}
        </div>
      }
      onStartOver={onStartOver}
    />
  );
}
