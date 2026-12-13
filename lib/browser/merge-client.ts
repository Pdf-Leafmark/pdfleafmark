/**
 * Runs a merge in a dedicated Web Worker (workers/merge.worker.ts), in the browser only.
 *
 * One worker per merge: terminating it is the only way to stop pdf-lib mid-way, and it gives
 * all memory back as soon as the merge ends. File bytes are transferred to the worker and the
 * result is transferred back; nothing is sent over the network.
 */
import { isMergeResponse, type MergeRequest, type WorkerMergeFailure } from "@/lib/pdf/merge-messages";

export type MergeRunFailure =
  | WorkerMergeFailure
  /** Took longer than the time limit, e.g. a hostile file that keeps the parser busy. */
  | "timeout"
  /** The worker crashed or could not start (often out of memory on phones). */
  | "worker"
  /** Stopped by the user. */
  | "cancelled";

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
  let worker: Worker | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let settle: ((error: MergeRunError) => void) | null = null;

  function stop() {
    clearTimeout(timer);
    worker?.terminate();
    worker = null;
  }

  const result = new Promise<{ pdf: Blob; pageCount: number }>((resolve, reject) => {
    let done = false;
    const fail = (error: MergeRunError) => {
      if (done) return;
      done = true;
      stop();
      reject(error);
    };
    settle = fail;

    timer = setTimeout(() => fail(new MergeRunError("timeout")), timeoutMs);

    void (async () => {
      let buffers: ArrayBuffer[];
      try {
        buffers = await Promise.all(files.map((f) => f.arrayBuffer()));
      } catch (error) {
        fail(new MergeRunError(error instanceof RangeError ? "memory" : "unknown"));
        return;
      }
      if (done) return; // cancelled while reading

      try {
        worker = new Worker(new URL("../../workers/merge.worker.ts", import.meta.url), { type: "module" });
      } catch {
        fail(new MergeRunError("worker"));
        return;
      }
      worker.addEventListener("error", () => fail(new MergeRunError("worker")));
      worker.addEventListener("messageerror", () => fail(new MergeRunError("worker")));
      worker.addEventListener("message", (event: MessageEvent<unknown>) => {
        const message = event.data;
        if (done || !isMergeResponse(message)) return;
        if (message.type === "progress") {
          onProgress?.(message.done / message.total);
        } else if (message.type === "done") {
          done = true;
          stop();
          resolve({ pdf: new Blob([message.pdf], { type: "application/pdf" }), pageCount: message.pageCount });
        } else {
          fail(new MergeRunError(message.reason, message.fileIndex));
        }
      });

      const request: MergeRequest = { type: "merge", files: buffers };
      worker.postMessage(request, buffers);
    })();
  });

  return {
    result,
    cancel: () => settle?.(new MergeRunError("cancelled")),
  };
}
