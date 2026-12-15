/**
 * Runs a merge in a dedicated Web Worker (workers/merge.worker.ts), in the browser only.
 * The worker's lifecycle (timeout, cancel, terminate) lives in worker-run.ts.
 * File bytes are transferred to the worker and the result is transferred back; nothing is sent
 * over the network.
 */
import { isMergeResponse, type MergeRequest, type MergeResponse, type WorkerMergeFailure } from "@/lib/pdf/merge-messages";
import { runInWorker, type RunFailure } from "./worker-run";

export type MergeRunFailure = WorkerMergeFailure | RunFailure;

export class MergeRunError extends Error {
  constructor(
    readonly reason: MergeRunFailure,
    readonly fileIndex?: number,
  ) {
    super(`Merge failed: ${reason}`);
    this.name = "MergeRunError";
  }
}

export interface MergeRun {
  /** Resolves with the merged PDF, or rejects with a MergeRunError. */
  result: Promise<{ pdf: Blob; pageCount: number }>;
  cancel: () => void;
}

interface Options {
  /** Fraction from 0 to 1. */
  onProgress?: (fraction: number) => void;
  timeoutMs?: number;
}

export function runMerge(files: readonly Blob[], { onProgress, timeoutMs = 5 * 60_000 }: Options = {}): MergeRun {
  return runInWorker<MergeResponse, { pdf: Blob; pageCount: number }>({
    // The literal new URL(...) lets the bundler find and emit the worker file.
    createWorker: () => new Worker(new URL("../../workers/merge.worker.ts", import.meta.url), { type: "module" }),
    prepare: async () => {
      const buffers = await Promise.all(files.map((f) => f.arrayBuffer()));
      const request: MergeRequest = { type: "merge", files: buffers };
      return { request, transfer: buffers };
    },
    isResponse: isMergeResponse,
    onMessage: (message) => {
      if (message.type === "progress") {
        onProgress?.(message.done / message.total);
        return undefined;
      }
      if (message.type === "done") {
        return { value: { pdf: new Blob([message.pdf], { type: "application/pdf" }), pageCount: message.pageCount } };
      }
      return { error: new MergeRunError(message.reason, message.fileIndex) };
    },
    makeError: (reason) => new MergeRunError(reason),
    timeoutMs,
  });
}
