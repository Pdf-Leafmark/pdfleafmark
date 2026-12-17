// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Runs an organize job in a dedicated Web Worker (workers/organize.worker.ts), in the browser
 * only. The worker's lifecycle (timeout, cancel, terminate) lives in worker-run.ts.
 * File bytes are transferred to the worker and the result is transferred back; nothing is sent
 * over the network.
 */
import type { OrganizePage } from "@/lib/pdf/organize";
import {
  isOrganizeResponse,
  type OrganizeRequest,
  type OrganizeResponse,
  type WorkerOrganizeFailure,
} from "@/lib/pdf/organize-messages";
import { runInWorker, type RunFailure } from "./worker-run";

export type OrganizeRunFailure = WorkerOrganizeFailure | RunFailure;

export class OrganizeRunError extends Error {
  constructor(readonly reason: OrganizeRunFailure) {
    super(`Organize failed: ${reason}`);
    this.name = "OrganizeRunError";
  }
}

export interface OrganizeRunResult {
  blob: Blob;
  pageCount: number;
  sourcePageCount: number;
}

export interface OrganizeRun {
  /** Resolves with the new PDF, or rejects with an OrganizeRunError. */
  result: Promise<OrganizeRunResult>;
  cancel: () => void;
}

interface Options {
  /** Fraction from 0 to 1. */
  onProgress?: (fraction: number) => void;
  timeoutMs?: number;
}

export function runOrganize(
  file: Blob,
  pages: OrganizePage[],
  { onProgress, timeoutMs = 5 * 60_000 }: Options = {},
): OrganizeRun {
  return runInWorker<OrganizeResponse, OrganizeRunResult>({
    // The literal new URL(...) lets the bundler find and emit the worker file.
    createWorker: () =>
      new Worker(new URL("../../workers/organize.worker.ts", import.meta.url), { type: "module" }),
    prepare: async () => {
      const buffer = await file.arrayBuffer();
      const request: OrganizeRequest = { type: "organize", file: buffer, pages };
      return { request, transfer: [buffer] };
    },
    isResponse: isOrganizeResponse,
    onMessage: (message) => {
      if (message.type === "progress") {
        onProgress?.(message.done / message.total);
        return undefined;
      }
      if (message.type === "done") {
        return {
          value: {
            blob: new Blob([message.file], { type: "application/pdf" }),
            pageCount: message.pageCount,
            sourcePageCount: message.sourcePageCount,
          },
        };
      }
      return { error: new OrganizeRunError(message.reason) };
    },
    makeError: (reason) => new OrganizeRunError(reason),
    timeoutMs,
  });
}
