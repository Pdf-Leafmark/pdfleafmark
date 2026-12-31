// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Adds page numbers in a dedicated Web Worker (workers/page-numbers.worker.ts), in the browser
 * only. The worker's lifecycle (timeout, cancel, terminate) lives in worker-run.ts. File bytes
 * are transferred to the worker and back; nothing is sent over the network.
 */
import type { PageNumbersSettings } from "@/lib/pdf/page-numbers";
import {
  isPageNumbersResponse,
  type PageNumbersRequest,
  type PageNumbersResponse,
  type WorkerPageNumbersFailure,
} from "@/lib/pdf/page-numbers-messages";
import { runInWorker, type MessageOutcome, type RunFailure, type WorkerRun } from "./worker-run";

const TIMEOUT_MS = 5 * 60_000;

export class PageNumbersRunError extends Error {
  constructor(readonly reason: WorkerPageNumbersFailure | RunFailure) {
    super(`Adding page numbers failed: ${reason}`);
    this.name = "PageNumbersRunError";
  }
}

interface PageNumbersRunResult {
  blob: Blob;
  pageCount: number;
}

/** @param onProgress Receives a fraction from 0 to 1. */
export function runPageNumbers(
  file: Blob,
  settings: PageNumbersSettings,
  onProgress: (fraction: number) => void,
): WorkerRun<PageNumbersRunResult> {
  function onMessage(message: PageNumbersResponse): MessageOutcome<PageNumbersRunResult> {
    switch (message.type) {
      case "progress":
        onProgress(message.done / message.total);
        return undefined;
      case "error":
        return { error: new PageNumbersRunError(message.reason) };
      case "done":
        return { value: { blob: new Blob([message.file], { type: "application/pdf" }), pageCount: message.pageCount } };
    }
  }

  return runInWorker<PageNumbersResponse, PageNumbersRunResult>({
    // The literal new URL(...) lets the bundler find and emit the worker file.
    createWorker: () => new Worker(new URL("../../workers/page-numbers.worker.ts", import.meta.url), { type: "module" }),
    prepare: async () => {
      const buffer = await file.arrayBuffer();
      const request: PageNumbersRequest = { type: "page-numbers", file: buffer, ...settings };
      return { request, transfer: [buffer] };
    },
    isResponse: isPageNumbersResponse,
    onMessage,
    makeError: (reason) => new PageNumbersRunError(reason),
    timeoutMs: TIMEOUT_MS,
  });
}
