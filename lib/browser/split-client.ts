/**
 * Runs a split in a dedicated Web Worker (workers/split.worker.ts), in the browser only.
 * The worker's lifecycle (timeout, cancel, terminate) lives in worker-run.ts.
 * File bytes are transferred to the worker and the results are transferred back; nothing is
 * sent over the network.
 */
import { isSplitResponse, type SplitRequest, type SplitResponse, type WorkerSplitFailure } from "@/lib/pdf/split-messages";
import { runInWorker, type RunFailure } from "./worker-run";

export type SplitRunFailure = WorkerSplitFailure | RunFailure;

export class SplitRunError extends Error {
  constructor(readonly reason: SplitRunFailure) {
    super(`Split failed: ${reason}`);
    this.name = "SplitRunError";
  }
}

export interface SplitRunResult {
  /** One PDF per group, in order. */
  parts: Blob[];
  /** All parts in one ZIP, when names were given for it. */
  zip: Blob | null;
  sourcePageCount: number;
}

export interface SplitRun {
  /** Resolves with the split PDFs, or rejects with a SplitRunError. */
  result: Promise<SplitRunResult>;
  cancel: () => void;
}

interface Options {
  /** One name per group to also build a ZIP, or null. */
  zipNames: string[] | null;
  /** Fraction from 0 to 1. */
  onProgress?: (fraction: number) => void;
  timeoutMs?: number;
}

export function runSplit(
  file: Blob,
  groups: number[][],
  { zipNames, onProgress, timeoutMs = 5 * 60_000 }: Options,
): SplitRun {
  return runInWorker<SplitResponse, SplitRunResult>({
    // The literal new URL(...) lets the bundler find and emit the worker file.
    createWorker: () => new Worker(new URL("../../workers/split.worker.ts", import.meta.url), { type: "module" }),
    prepare: async () => {
      const buffer = await file.arrayBuffer();
      const request: SplitRequest = { type: "split", file: buffer, groups, zipNames };
      return { request, transfer: [buffer] };
    },
    isResponse: isSplitResponse,
    onMessage: (message) => {
      if (message.type === "progress") {
        onProgress?.(message.done / message.total);
        return undefined;
      }
      if (message.type === "done") {
        const pdf = (buffer: ArrayBuffer) => new Blob([buffer], { type: "application/pdf" });
        return {
          value: {
            parts: message.parts.map(pdf),
            zip: message.zip ? new Blob([message.zip], { type: "application/zip" }) : null,
            sourcePageCount: message.sourcePageCount,
          },
        };
      }
      return { error: new SplitRunError(message.reason) };
    },
    makeError: (reason) => new SplitRunError(reason),
    timeoutMs,
  });
}
