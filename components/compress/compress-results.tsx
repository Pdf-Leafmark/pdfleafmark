"use client";

import { type ReactNode } from "react";
import Link from "next/link";
import { CircleAlert, CircleCheck, Download, FolderArchive } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatFileSize } from "@/lib/format";
import { percentSaved } from "@/lib/pdf/compress-plan";
import { ZIP_NAME, isDone, isOverTarget, type CompressOutcome, type CompressedFile, type ZipResult } from "./use-compress-run";

interface CompressResultsProps {
  outcomes: readonly CompressOutcome[];
  zip: ZipResult | null;
  /** The size limit as it was typed, if there was one. */
  target: string | null;
  errorText: (reason: string) => string;
  onDownload: () => void;
  onTryAgain: () => void;
  onStartOver: () => void;
}

const link = "rounded-sm font-medium text-primary underline underline-offset-4 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none";

export function CompressResults({ outcomes, zip, target, errorText, onDownload, onTryAgain, onStartOver }: CompressResultsProps) {
  const done = outcomes.filter(isDone);
  const only = outcomes.length === 1 ? outcomes[0] : null;
  const overTarget = target !== null && outcomes.some(isOverTarget);

  return (
    <div className="flex flex-col items-center gap-4 rounded-xl border bg-card px-4 py-10 text-center sm:px-6">
      {overTarget ? (
        <CircleAlert className="size-10 text-destructive" aria-hidden="true" />
      ) : (
        <CircleCheck className="size-10 text-success" aria-hidden="true" />
      )}
      <h2 className="text-lg font-semibold">{titleFor(outcomes, target)}</h2>
      {done.length > 0 && <Sizes files={done} />}
      {done.length === 0 && (
        <p className="max-w-lg text-muted-foreground">
          We couldn&apos;t make {only ? only.source.name : "these files"} smaller with these settings, so there is nothing
          to download. {only ? "Your original is" : "Your originals are"} the best version.
          {target === null && " A stronger level may still help."}
        </p>
      )}
      {overTarget && <OverTarget target={target} single={only !== null} />}
      {only && isDone(only) && (
        <Button size="lg" asChild className="h-auto min-h-12 max-w-full whitespace-normal">
          <a href={only.url} download={only.name} onClick={onDownload}>
            <Download aria-hidden="true" />
            <span className="min-w-0 break-words">Download {only.name}</span>
          </a>
        </Button>
      )}
      {zip && (
        <Button size="lg" asChild>
          <a href={zip.url} download={ZIP_NAME} onClick={onDownload}>
            <FolderArchive aria-hidden="true" />
            Download all as ZIP ({formatFileSize(zip.size)})
          </a>
        </Button>
      )}
      {!only && (
        <ul aria-label="Results" className="flex w-full max-w-3xl flex-col gap-2 text-left">
          {outcomes.map((outcome) => (
            <ResultRow key={outcome.id} outcome={outcome} errorText={errorText}>
              {isDone(outcome) && (
                <Button variant="outline" className="flex-1 sm:flex-none" asChild>
                  <a href={outcome.url} download={outcome.name} onClick={onDownload} aria-label={`Download ${outcome.name}`}>
                    <Download aria-hidden="true" />
                    Download
                  </a>
                </Button>
              )}
            </ResultRow>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap justify-center gap-2">
        <Button variant="outline" onClick={onTryAgain}>
          Try other settings
        </Button>
        <Button variant="link" onClick={onStartOver}>
          Start over
        </Button>
      </div>
    </div>
  );
}

function titleFor(outcomes: readonly CompressOutcome[], target: string | null): string {
  // A missed limit comes first: it is what the visitor asked for.
  const over = outcomes.filter(isOverTarget).length;
  if (target !== null && over > 0) {
    if (outcomes.length === 1) return `Your PDF is still over ${target} MB`;
    return `${over} of ${outcomes.length} PDFs ${over === 1 ? "is" : "are"} still over ${target} MB`;
  }
  const done = outcomes.filter(isDone);
  const smaller = done.filter((file) => file.smaller).length;
  if (done.length === 0) return outcomes.length === 1 ? "This PDF is already compact" : "These PDFs are already compact";
  // Only an extra was applied, so nothing got smaller.
  if (smaller === 0) return done.length === 1 ? "Your PDF is ready" : `Your ${done.length} PDFs are ready`;
  if (outcomes.length === 1) return "Your PDF is smaller";
  return smaller === 1 ? "1 PDF is smaller" : `${smaller} PDFs are smaller`;
}

/** Before and after, for all finished files together. */
function Sizes({ files }: { files: readonly CompressedFile[] }) {
  const before = files.reduce((sum, { source }) => sum + source.size, 0);
  const after = files.reduce((sum, { blob }) => sum + blob.size, 0);
  const saved = percentSaved(before, after);
  return (
    <p className="flex flex-wrap items-baseline justify-center gap-x-3 gap-y-1 tabular-nums">
      <span className="text-xl text-muted-foreground">
        <span className="sr-only">Before: </span>
        {formatFileSize(before)} <span aria-hidden="true">→</span>
      </span>
      <span className="text-3xl font-semibold sm:text-4xl">
        <span className="sr-only">After: </span>
        {formatFileSize(after)}
      </span>
      {saved > 0 && <span className="rounded-full bg-primary/10 px-3 py-0.5 text-sm font-medium text-primary">{saved}% smaller</span>}
    </p>
  );
}

function OverTarget({ target, single }: { target: string; single: boolean }) {
  return (
    <p className="flex max-w-xl items-start gap-3 rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-left text-sm">
      <CircleAlert className="mt-0.5 size-5 shrink-0 text-destructive" aria-hidden="true" />
      <span>
        {single ? "We couldn't get this file down to" : "We couldn't get every file down to"} {target} MB. This is the smallest
        we could make {single ? "it" : "them"}. Splitting {single ? "it" : "large files"} into parts may help:{" "}
        <Link href="/split-pdf/" className={link}>
          Split PDF
        </Link>
      </span>
    </p>
  );
}

function ResultRow({ outcome, errorText, children }: { outcome: CompressOutcome; errorText: (reason: string) => string; children: ReactNode }) {
  const name = isDone(outcome) ? outcome.name : outcome.source.name;
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border p-3 sm:flex-nowrap">
      <div className="min-w-0 flex-1 basis-full sm:basis-auto">
        {/* File names are untrusted: rendered as plain text only. */}
        <p className="truncate text-sm font-medium" title={name}>
          {name}
        </p>
        <p className={outcome.status === "failed" ? "text-xs text-destructive" : "text-xs text-muted-foreground"}>
          {describe(outcome, errorText)}
        </p>
      </div>
      {children}
    </li>
  );
}

function describe(outcome: CompressOutcome, errorText: (reason: string) => string): string {
  const before = formatFileSize(outcome.source.size);
  if (outcome.status === "failed") return errorText(outcome.reason);
  const limit = outcome.overTarget ? " · Still over your limit" : "";
  if (outcome.status === "no-gain") return `${before} · Already compact, so your original is best${limit}`;
  const after = formatFileSize(outcome.blob.size);
  const saved = outcome.smaller ? `${percentSaved(outcome.source.size, outcome.blob.size)}% smaller` : "about the same size";
  return `${before} → ${after} · ${saved}${limit}`;
}
