// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Runs a rotate job in a dedicated Web Worker (workers/rotate.worker.ts), in the browser only.
 * The worker's lifecycle (timeout, cancel, terminate) lives in worker-run.ts. File bytes are
 * transferred to the worker and back; nothing is sent over the network.
 */
import {
  isRotateResponse,
  type RotateRequest,
  type RotateResponse,
  type WorkerRotateFailure,
} from "@/lib/pdf/rotate-messages";
import type { Rotation } from "@/lib/pdf/rotation";
import { runInWorker, type MessageOutcome, type RunFailure, type WorkerRun } from "./worker-run";

const TIMEOUT_MS = 5 * 60_000;

export class RotateRunError extends Error {
  constructor(readonly reason: WorkerRotateFailure | RunFailure) {
    super(`Rotate failed: ${reason}`);
    this.name = "RotateRunError";
  }
}

interface RotateRunResult {
  blob: Blob;
  pageCount: number;
}

/** @param onProgress Receives a fraction from 0 to 1. */
export function runRotate(
  file: Blob,
  rotations: Rotation[],
  onProgress: (fraction: number) => void,
): WorkerRun<RotateRunResult> {
  function onMessage(message: RotateResponse): MessageOutcome<RotateRunResult> {
    switch (message.type) {
      case "progress":
        onProgress(message.done / message.total);
        return undefined;
      case "error":
        return { error: new RotateRunError(message.reason) };
      case "done":
        return { value: { blob: new Blob([message.file], { type: "application/pdf" }), pageCount: message.pageCount } };
    }
  }

  return runInWorker<RotateResponse, RotateRunResult>({
    // The literal new URL(...) lets the bundler find and emit the worker file.
    createWorker: () => new Worker(new URL("../../workers/rotate.worker.ts", import.meta.url), { type: "module" }),
    prepare: async () => {
      const buffer = await file.arrayBuffer();
      const request: RotateRequest = { type: "rotate", file: buffer, rotations };
      return { request, transfer: [buffer] };
    },
    isResponse: isRotateResponse,
    onMessage,
    makeError: (reason) => new RotateRunError(reason),
    timeoutMs: TIMEOUT_MS,
  });
}
