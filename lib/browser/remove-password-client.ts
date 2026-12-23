// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Removes a PDF's password in a dedicated Web Worker (workers/remove-password.worker.ts), in the
 * browser only. The worker's lifecycle (timeout, cancel, terminate) lives in worker-run.ts. The
 * file and the password go to the worker and nowhere else.
 */
import {
  isRemovePasswordResponse,
  type RemovePasswordRequest,
  type RemovePasswordResponse,
  type WorkerRemovePasswordFailure,
} from "@/lib/pdf/remove-password-messages";
import { runInWorker, type RunFailure, type WorkerRun } from "./worker-run";

const TIMEOUT_MS = 5 * 60_000;

export class RemovePasswordRunError extends Error {
  constructor(readonly reason: WorkerRemovePasswordFailure | RunFailure) {
    super(`Remove password failed: ${reason}`);
    this.name = "RemovePasswordRunError";
  }
}

interface UnlockedPdf {
  blob: Blob;
  pageCount: number;
}

/**
 * @param password "" for a file that opens without one and only has restrictions.
 * @param onProgress Receives a fraction from 0 to 1.
 */
export function runRemovePassword(
  source: Blob,
  password: string,
  onProgress: (fraction: number) => void,
): WorkerRun<UnlockedPdf> {
  return runInWorker<RemovePasswordResponse, UnlockedPdf>({
    // The literal new URL(...) lets the bundler find and emit the worker file.
    createWorker: () =>
      new Worker(new URL("../../workers/remove-password.worker.ts", import.meta.url), { type: "module" }),
    prepare: async () => {
      const file = await source.arrayBuffer();
      return { request: { type: "remove-password", file, password } satisfies RemovePasswordRequest, transfer: [file] };
    },
    isResponse: isRemovePasswordResponse,
    onMessage: (message) => {
      if (message.type === "error") return { error: new RemovePasswordRunError(message.reason) };
      if (message.type === "done") {
        const { file, pageCount } = message;
        return { value: { blob: new Blob([file], { type: "application/pdf" }), pageCount } };
      }
      onProgress(message.done / message.total);
    },
    makeError: (reason) => new RemovePasswordRunError(reason),
    timeoutMs: TIMEOUT_MS,
  });
}
