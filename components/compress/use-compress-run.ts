"use client";

import { useEffect, useRef, useState } from "react";
import type { ListedFile } from "@/components/tool/file-list";
import type { CompressLevel, ToolAction } from "@/lib/analytics/events";
import { trackToolEvent } from "@/lib/analytics/track";
import { compressedNames, isSmaller, type CompressOptions } from "@/lib/pdf/compress-plan";
import type { WorkerRun } from "@/lib/browser/worker-run";

/** A finished file that can be downloaded. */
export interface CompressedFile {
  status: "done";
  id: string;
  /** The original. */
  source: File;
  /** Download name of the new PDF. */
  name: string;
  blob: Blob;
  url: string;
  /** False when only an extra (grey images, removed details) was applied. */
  smaller: boolean;
  /** True when a size limit was set and this file is still over it. */
  overTarget: boolean;
}

export type CompressOutcome =
  | CompressedFile
  /** `overTarget` is about the original here, because there is no new file. */
  | { status: "no-gain"; id: string; source: File; overTarget: boolean }
  | { status: "failed"; id: string; source: File; reason: string };

export interface ZipResult {
  url: string;
  size: number;
}

type Phase =
  | { kind: "editing" }
  | { kind: "compressing"; percent: number; index: number; count: number; name: string }
  | { kind: "done"; outcomes: CompressOutcome[]; zip: ZipResult | null };

export interface CompressJob {
  files: readonly ListedFile[];
  options: CompressOptions;
  level: CompressLevel;
}

export const ZIP_NAME = "compressed-pdfs.zip";

export const isDone = (outcome: CompressOutcome): outcome is CompressedFile => outcome.status === "done";

export const isOverTarget = (outcome: CompressOutcome) => outcome.status !== "failed" && outcome.overTarget;

const reasonOf = (error: unknown) => (error as { reason?: string }).reason ?? "unknown";

/** Why nothing came out of a run, as one category for analytics. */
function overallReason(outcomes: readonly CompressOutcome[]): string {
  const failed = outcomes.find((outcome) => outcome.status === "failed");
  return outcomes.some((outcome) => outcome.status === "no-gain") || !failed ? "no-gain" : failed.reason;
}

/** For the result of one run: which file is done, and how large it is. */
function toOutcome({ id, file }: ListedFile, name: string, blob: Blob | null, options: CompressOptions): CompressOutcome {
  const overTarget = options.targetBytes !== null && (blob ?? file).size > options.targetBytes;
  if (!blob) return { status: "no-gain", id, source: file, overTarget };
  return {
    status: "done",
    id,
    source: file,
    name,
    blob,
    url: URL.createObjectURL(blob),
    smaller: isSmaller(file.size, blob.size),
    overTarget,
  };
}

/**
 * Compresses files one after the other, each in its own Web Worker, so the memory of one is freed
 * before the next. A file that fails does not stop the others.
 */
export function useCompressRun(announce: (message: string) => void, setError: (message: string | null) => void, errorText: (reason: string) => string) {
  const [phase, setPhase] = useState<Phase>({ kind: "editing" });
  const run = useRef<WorkerRun<unknown> | null>(null);
  // What analytics is told about the current job.
  const counts = useRef<{ files: number; level: CompressLevel; pages?: number }>({ files: 0, level: "light" });
  // Bumped by every start, cancel and start over, so a stale run never updates the UI.
  const generation = useRef(0);

  const track = (action: ToolAction, reason?: string) => trackToolEvent("compress-pdf", action, { ...counts.current, reason });

  // Stop a run if the user leaves the page.
  useEffect(
    () => () => {
      generation.current += 1;
      run.current?.cancel();
    },
    [],
  );

  // The results' blob: URLs live exactly as long as the results are shown.
  useEffect(() => {
    if (phase.kind !== "done") return;
    return () => {
      for (const outcome of phase.outcomes) if (isDone(outcome)) URL.revokeObjectURL(outcome.url);
      if (phase.zip) URL.revokeObjectURL(phase.zip.url);
    };
  }, [phase]);

  function fail(reason: string) {
    track("failed", reason);
    const message = errorText(reason);
    setPhase({ kind: "editing" });
    setError(message);
    announce(`Compressing failed. ${message}`);
  }

  async function start({ files, options, level }: CompressJob) {
    const token = ++generation.current;
    const stale = () => generation.current !== token;
    const names = compressedNames(files.map((f) => f.name));
    const progress = (index: number) => ({ kind: "compressing" as const, index, count: files.length, name: files[index].name });
    counts.current = { files: files.length, level };
    setError(null);
    setPhase({ ...progress(0), percent: 0 });
    announce(files.length === 1 ? "Compressing your PDF." : `Compressing ${files.length} PDFs.`);
    track("started");

    let client: typeof import("@/lib/browser/compress-client");
    try {
      // Loaded on first use, which keeps it (and its worker) out of the initial page load.
      client = await import("@/lib/browser/compress-client");
    } catch {
      if (!stale()) fail("load");
      return;
    }

    const outcomes: CompressOutcome[] = [];
    const drop = () => outcomes.filter(isDone).forEach(({ url }) => URL.revokeObjectURL(url));
    let pages = 0;
    for (const [index, file] of files.entries()) {
      if (stale()) return drop();
      const show = (fraction: number) => {
        if (!stale()) setPhase({ ...progress(index), percent: ((index + fraction) / files.length) * 100 });
      };
      show(0);
      const current = client.runCompress(file.file, options, show);
      run.current = current;
      try {
        const { blob, pageCount } = await current.result;
        if (stale()) return drop();
        pages += pageCount;
        outcomes.push(toOutcome(file, names[index], blob, options));
      } catch (error) {
        if (stale()) return drop();
        outcomes.push({ status: "failed", id: file.id, source: file.file, reason: reasonOf(error) });
      }
    }
    if (pages > 0) counts.current = { ...counts.current, pages };

    const done = outcomes.filter(isDone);
    const zip = done.length > 1 ? await makeZip(client, done) : null;
    if (stale()) {
      if (zip) URL.revokeObjectURL(zip.url);
      return drop();
    }
    run.current = null;
    if (outcomes.every((outcome) => outcome.status === "failed")) return fail(overallReason(outcomes));
    if (done.length > 0) track("completed");
    else track("failed", overallReason(outcomes));
    setPhase({ kind: "done", outcomes, zip });
    announce(doneMessage(done.length, outcomes.filter(isOverTarget).length));
  }

  /** Null if there is not enough memory for it. The files can still be downloaded one by one. */
  async function makeZip(client: typeof import("@/lib/browser/compress-client"), files: readonly CompressedFile[]) {
    const current = client.runZip(files);
    run.current = current;
    try {
      const blob = await current.result;
      return { url: URL.createObjectURL(blob), size: blob.size };
    } catch {
      return null;
    }
  }

  /** Stops any run and goes back to the settings, without a message. For "Start over". */
  function reset() {
    generation.current += 1;
    run.current?.cancel();
    run.current = null;
    setPhase({ kind: "editing" });
  }

  function cancel() {
    track("cancelled");
    reset();
    announce("Cancelled. Your files and settings are still here.");
  }

  function editAgain() {
    reset();
    announce("Back to the settings. Your files are still here.");
  }

  return { phase, start, reset, cancel, editAgain, onDownload: () => track("downloaded") };
}

function doneMessage(count: number, overTarget: number): string {
  const limit = overTarget === 0 ? "" : ` ${overTarget === 1 ? "1 PDF is" : `${overTarget} PDFs are`} still over your size limit.`;
  if (count === 0) return `Finished.${limit} There is nothing to download, because the files can't be made smaller with these settings.`;
  return `Done.${limit} ${count === 1 ? "Your PDF is" : `${count} PDFs are`} ready to download.`;
}
