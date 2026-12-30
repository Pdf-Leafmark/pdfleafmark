// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Compresses PDFs in a dedicated Web Worker (workers/compress.worker.ts), in the browser only.
 * The worker's lifecycle (timeout, cancel, terminate) lives in worker-run.ts.
 */
import {
  isCompressResponse,
  type CompressRequest,
  type CompressResponse,
  type WorkerCompressFailure,
  type ZipRequest,
} from "@/lib/pdf/compress-messages";
import type { CompressOptions } from "@/lib/pdf/compress-plan";
import { runInWorker, type RunFailure, type WorkerRun } from "./worker-run";

/** For one file. A size limit can take several tries. */
const TIMEOUT_MS = 10 * 60_000;

export type CompressRunFailure = WorkerCompressFailure | RunFailure;

export class CompressRunError extends Error {
  constructor(readonly reason: CompressRunFailure) {
    super(`Compress failed: ${reason}`);
    this.name = "CompressRunError";
  }
}

export interface CompressedPdf {
  /** Null if the file can't be made smaller. */
  blob: Blob | null;
  pageCount: number;
}

const shared = {
  // The literal new URL(...) lets the bundler find and emit the worker file.
  createWorker: () => new Worker(new URL("../../workers/compress.worker.ts", import.meta.url), { type: "module" }),
  isResponse: isCompressResponse,
  makeError: (reason: RunFailure) => new CompressRunError(reason),
  timeoutMs: TIMEOUT_MS,
};

/** @param onProgress Receives a fraction from 0 to 1. */
export function runCompress(
  source: Blob,
  options: CompressOptions,
  onProgress: (fraction: number) => void,
): WorkerRun<CompressedPdf> {
  return runInWorker<CompressResponse, CompressedPdf>({
    ...shared,
    prepare: async () => {
      const file = await source.arrayBuffer();
      return { request: { type: "compress", file, options } satisfies CompressRequest, transfer: [file] };
    },
    onMessage: (message) => {
      if (message.type === "error") return { error: new CompressRunError(message.reason) };
      if (message.type === "progress") onProgress(message.done / message.total);
      if (message.type !== "done") return undefined;
      const { file, pageCount } = message;
      return { value: { blob: file && new Blob([file], { type: "application/pdf" }), pageCount } };
    },
  });
}

/** Packs finished PDFs into one ZIP. Names must be distinct. */
export function runZip(files: readonly { name: string; blob: Blob }[]): WorkerRun<Blob> {
  return runInWorker<CompressResponse, Blob>({
    ...shared,
    prepare: async () => {
      const entries = await Promise.all(files.map(async ({ name, blob }) => ({ name, file: await blob.arrayBuffer() })));
      return { request: { type: "zip", files: entries } satisfies ZipRequest, transfer: entries.map(({ file }) => file) };
    },
    onMessage: (message) => {
      if (message.type === "error") return { error: new CompressRunError(message.reason) };
      return message.type === "zipped" ? { value: new Blob([message.file], { type: "application/zip" }) } : undefined;
    },
  });
}
