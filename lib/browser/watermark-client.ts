// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Runs a watermark job in a dedicated Web Worker (workers/watermark.worker.ts), in the browser
 * only. The worker's lifecycle (timeout, cancel, terminate) lives in worker-run.ts. File bytes
 * are transferred to the worker and back; nothing is sent over the network.
 */
import type { WatermarkSettings } from "@/lib/pdf/watermark";
import {
  isWatermarkResponse,
  type WatermarkRequest,
  type WatermarkResponse,
  type WorkerWatermarkFailure,
} from "@/lib/pdf/watermark-messages";
import { runInWorker, type MessageOutcome, type RunFailure, type WorkerRun } from "./worker-run";

const TIMEOUT_MS = 5 * 60_000;

export class WatermarkRunError extends Error {
  constructor(readonly reason: WorkerWatermarkFailure | RunFailure) {
    super(`Watermark failed: ${reason}`);
    this.name = "WatermarkRunError";
  }
}

interface WatermarkRunResult {
  blob: Blob;
  pageCount: number;
}

/**
 * @param makePng Draws the watermark at full quality. Called when the run starts.
 * @param onProgress Receives a fraction from 0 to 1.
 */
export function runWatermark(
  file: Blob,
  makePng: () => Promise<Blob>,
  settings: WatermarkSettings,
  onProgress: (fraction: number) => void,
): WorkerRun<WatermarkRunResult> {
  function onMessage(message: WatermarkResponse): MessageOutcome<WatermarkRunResult> {
    switch (message.type) {
      case "progress":
        onProgress(message.done / message.total);
        return undefined;
      case "error":
        return { error: new WatermarkRunError(message.reason) };
      case "done":
        return { value: { blob: new Blob([message.file], { type: "application/pdf" }), pageCount: message.pageCount } };
    }
  }

  return runInWorker<WatermarkResponse, WatermarkRunResult>({
    // The literal new URL(...) lets the bundler find and emit the worker file.
    createWorker: () => new Worker(new URL("../../workers/watermark.worker.ts", import.meta.url), { type: "module" }),
    prepare: async () => {
      const png = await (await makePng()).arrayBuffer();
      const buffer = await file.arrayBuffer();
      const request: WatermarkRequest = { type: "watermark", file: buffer, png, ...settings };
      return { request, transfer: [buffer, png] };
    },
    isResponse: isWatermarkResponse,
    onMessage,
    makeError: (reason) => new WatermarkRunError(reason),
    timeoutMs: TIMEOUT_MS,
  });
}
