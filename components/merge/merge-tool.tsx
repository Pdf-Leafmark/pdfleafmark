"use client";

import { useEffect, useRef, useState } from "react";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropZone } from "@/components/tool/drop-zone";
import { FileList, isProtected, type ListedFile } from "@/components/tool/file-list";
import { ErrorMessage, ProgressPanel, ResultPanel } from "@/components/tool/status-panels";
import { useThumbnails } from "@/components/tool/use-thumbnails";
import { trackToolEvent } from "@/lib/analytics/track";
import { formatFileSize } from "@/lib/format";
import { MAX_MERGE_BYTES, moveItem, partitionBySizeLimit, partitionPdfFiles } from "@/lib/files";
import type { MergeRun, MergeRunError } from "@/lib/browser/merge-client";

type SelectedFile = ListedFile;

type Phase =
  | { kind: "editing" }
  | { kind: "merging"; percent: number }
  | { kind: "done"; url: string; size: number; pageCount: number; fileCount: number };

let nextId = 0;

/** Thumbnail bitmap width in device pixels: the 64 px slot at up to 3x screen density. */
const THUMBNAIL_WIDTH = 192;

const OUTPUT_NAME = "merged.pdf";

/** Error text for a failed merge: what happened and what to do next. File names are shown as plain text. */
function mergeErrorMessage(error: MergeRunError, files: readonly SelectedFile[]): string {
  const name = error.fileIndex === undefined ? undefined : files[error.fileIndex]?.name;
  switch (error.reason) {
    case "encrypted":
      return `${name ?? "One of the files"} is protected with a password or permissions, so it can't be merged. Remove its protection with our Remove password tool, then add the new file instead.`;
    case "invalid":
      return `${name ?? "One of the files"} can't be read. It may be damaged. Remove it from the list and try again.`;
    case "memory":
    case "worker":
      return "Your browser ran out of memory while merging. Try fewer or smaller files, or use a computer instead of a phone.";
    case "timeout":
      return "Merging took too long and was stopped. One of the files may be damaged. Try merging fewer files at a time to find it.";
    default:
      return "Something went wrong while merging. Your files are still here, so you can try again.";
  }
}

export function MergeTool() {
  const [files, setFiles] = useState<SelectedFile[]>([]);
  const [phase, setPhase] = useState<Phase>({ kind: "editing" });
  const [error, setError] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const run = useRef<MergeRun | null>(null);
  // Bumped by every start, cancel and start over, so a stale merge never updates the UI.
  const generation = useRef(0);
  const thumbnails = useThumbnails(files, THUMBNAIL_WIDTH);

  // Stop a running merge if the user leaves the page.
  useEffect(() => () => run.current?.cancel(), []);

  // The merged PDF's blob: URL lives exactly as long as the result is shown.
  const resultUrl = phase.kind === "done" ? phase.url : null;
  useEffect(() => {
    if (!resultUrl) return;
    return () => URL.revokeObjectURL(resultUrl);
  }, [resultUrl]);

  const totalSize = files.reduce((sum, f) => sum + f.size, 0);

  function addFiles(selected: File[]) {
    const { pdfs, rejected } = partitionPdfFiles(selected);
    const { fits, tooBig } = partitionBySizeLimit(pdfs, totalSize, MAX_MERGE_BYTES);
    const problems: string[] = [];
    if (rejected.length > 0) {
      const names = rejected.map((f) => f.name).join(", ");
      problems.push(
        rejected.length === 1
          ? `${names} is not a PDF, so it was not added. Choose files that end in .pdf.`
          : `${rejected.length} files are not PDFs, so they were not added (${names}). Choose files that end in .pdf.`,
      );
    }
    if (tooBig.length > 0) {
      const names = tooBig.map((f) => f.name).join(", ");
      problems.push(
        `${names} ${tooBig.length === 1 ? "was" : "were"} not added: the files together would be over ${formatFileSize(MAX_MERGE_BYTES)}, the most this tool can merge in a browser tab. Merge in smaller groups instead.`,
      );
    }
    setError(problems.length > 0 ? problems.join(" ") : null);
    if (fits.length === 0) return;
    setFiles((current) => [
      ...current,
      ...fits.map((file) => ({ id: `f${nextId++}`, name: file.name, size: file.size, file })),
    ]);
    setAnnouncement(`${fits.length} ${fits.length === 1 ? "file" : "files"} added.`);
  }

  function moveFile(from: number, to: number) {
    const name = files[from]?.name;
    if (!name || to < 0 || to >= files.length) return;
    setFiles((current) => moveItem(current, from, to));
    setAnnouncement(`${name} moved to position ${to + 1} of ${files.length}.`);
  }

  function removeFile(id: string) {
    setFiles((current) => current.filter((f) => f.id !== id));
    setAnnouncement("File removed.");
  }

  async function startMerge() {
    const token = ++generation.current;
    const order = files;
    setError(null);
    setPhase({ kind: "merging", percent: 0 });
    setAnnouncement(`Merging ${order.length} PDFs.`);
    trackToolEvent("merge-pdf", "started", { files: order.length });

    // Loaded on first use: keeps the merge client (and its worker) out of the initial page load.
    let runMerge: typeof import("@/lib/browser/merge-client").runMerge;
    try {
      ({ runMerge } = await import("@/lib/browser/merge-client"));
    } catch {
      if (generation.current !== token) return;
      setPhase({ kind: "editing" });
      trackToolEvent("merge-pdf", "failed", { files: order.length, reason: "load" });
      setError("The merge tool could not load. Check your connection and reload the page. Your files stay on your device.");
      return;
    }
    if (generation.current !== token) return; // cancelled while loading
    const current = runMerge(
      order.map((f) => f.file),
      { onProgress: (fraction) => setPhase((p) => (p.kind === "merging" ? { ...p, percent: fraction * 100 } : p)) },
    );
    run.current = current;

    try {
      const { pdf, pageCount } = await current.result;
      if (generation.current !== token) return;
      setPhase({ kind: "done", url: URL.createObjectURL(pdf), size: pdf.size, pageCount, fileCount: order.length });
      setAnnouncement(`Merge finished. Your ${pageCount}-page PDF is ready to download.`);
      trackToolEvent("merge-pdf", "completed", { files: order.length, pages: pageCount });
    } catch (e) {
      if (generation.current !== token) return;
      const failure = e as MergeRunError;
      if (failure.reason === "cancelled") return; // cancelMerge already updated the UI
      // Only the failure category is sent, never the message (it can contain a file name).
      trackToolEvent("merge-pdf", "failed", { files: order.length, reason: failure.reason ?? "unknown" });
      const message = mergeErrorMessage(failure, order);
      setPhase({ kind: "editing" });
      setError(message);
      setAnnouncement(`Merge failed. ${message}`);
    } finally {
      if (run.current === current) run.current = null;
    }
  }

  function cancelMerge() {
    trackToolEvent("merge-pdf", "cancelled", { files: files.length });
    generation.current += 1;
    run.current?.cancel();
    run.current = null;
    setPhase({ kind: "editing" });
    setAnnouncement("Merge cancelled. Your files are still in the list.");
  }

  function startOver() {
    generation.current += 1;
    run.current?.cancel();
    run.current = null;
    setFiles([]);
    setError(null);
    setPhase({ kind: "editing" });
    setAnnouncement("Cleared. Select PDF files to start again.");
  }

  const blocked = files.reduce(
    (count, f) => {
      const t = thumbnails[f.id];
      if (t?.status === "error" && t.reason === "invalid") count.unreadable += 1;
      if (isProtected(t)) count.protected += 1;
      return count;
    },
    { unreadable: 0, protected: 0 },
  );
  const canMerge = files.length >= 2 && blocked.unreadable === 0 && blocked.protected === 0;

  return (
    <div className="flex flex-col gap-4">
      {error && <ErrorMessage onDismiss={() => setError(null)}>{error}</ErrorMessage>}

      {phase.kind === "done" ? (
        <ResultPanel
          title="Your merged PDF is ready"
          detail={`${phase.fileCount} files combined into one PDF: ${phase.pageCount} ${phase.pageCount === 1 ? "page" : "pages"}, ${formatFileSize(phase.size)}.`}
          action={
            <Button size="lg" asChild>
              <a
                href={phase.url}
                download={OUTPUT_NAME}
                onClick={() =>
                  trackToolEvent("merge-pdf", "downloaded", { files: phase.fileCount, pages: phase.pageCount })
                }
              >
                <Download aria-hidden="true" />
                Download {OUTPUT_NAME}
              </a>
            </Button>
          }
          onStartOver={startOver}
        />
      ) : phase.kind === "merging" ? (
        <ProgressPanel label={`Merging ${files.length} PDFs`} percent={phase.percent} onCancel={cancelMerge} />
      ) : files.length === 0 ? (
        <DropZone onFiles={addFiles} buttonLabel="Select PDF files" />
      ) : (
        <>
          <FileList files={files} thumbnails={thumbnails} onMove={moveFile} onRemove={removeFile} />
          <DropZone onFiles={addFiles} buttonLabel="Add more files" compact />
          <div className="flex flex-col items-center gap-2 sm:flex-row sm:justify-between">
            <p className="text-sm text-muted-foreground">
              {files.length} {files.length === 1 ? "file" : "files"}, {formatFileSize(totalSize)} in total
              {files.length < 2 && ". Add at least one more PDF to merge."}
              {files.length >= 2 && blocked.unreadable > 0 && (
                <span className="text-destructive">
                  . Remove {blocked.unreadable === 1 ? "the file that can't be read" : "the files that can't be read"}{" "}
                  to merge.
                </span>
              )}
              {files.length >= 2 && blocked.unreadable === 0 && blocked.protected > 0 && (
                <span className="text-destructive">
                  .{" "}
                  {blocked.protected === 1
                    ? "One file is protected. Remove its protection, then add the unlocked copy instead."
                    : `${blocked.protected} files are protected. Remove their protection, then add the unlocked copies instead.`}
                </span>
              )}
            </p>
            <div className="flex w-full gap-2 sm:w-auto">
              <Button variant="ghost" onClick={startOver}>
                Clear all
              </Button>
              <Button size="lg" className="flex-1 sm:flex-none" disabled={!canMerge} onClick={startMerge}>
                Merge PDFs
              </Button>
            </div>
          </div>
        </>
      )}

      {/* Screen-reader announcements for file changes, progress and results. */}
      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>
    </div>
  );
}
