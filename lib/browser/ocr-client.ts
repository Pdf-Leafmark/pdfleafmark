// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Reads the text in scanned pages (OCR) and adds it to the PDF, in the browser only. Import with
 * `await import(...)` so pdf.js and Tesseract stay out of the initial page bundle.
 *
 * Pages are read one at a time: pdf.js draws a page, Tesseract reads the picture in its own Web
 * Worker, and only the words are kept. A second worker (workers/ocr.worker.ts) then writes them all
 * into the PDF. The engine and its language models come from our own origin; the file, its pictures
 * and its text are never sent anywhere.
 */
import { createWorker, type Worker as Tesseract } from "tesseract.js";
import type { OcrLanguageCode } from "@/lib/ocr/languages";
import { pageWords, type OcrPage } from "@/lib/ocr/page-words";
import type { ExtractedPage } from "@/lib/pdf/extract-text";
import { isOcrResponse, type OcrRequest, type OcrResponse, type WorkerOcrFailure } from "@/lib/pdf/ocr-messages";
import { ThumbnailError, openPreview, type PdfPreview } from "./pdf-thumbnail";
import { runInWorker, type RunFailure, type WorkerRun } from "./worker-run";

// Must match the folder made by scripts/copy-pdfjs-assets.mjs, so package.json pins the exact version.
const ASSETS = "/vendor/tesseract-7.0.0";

/** Long enough for a slow phone connection to fetch the engine and several models. */
const LOAD_TIMEOUT_MS = 5 * 60_000;
/** A dense page takes a few seconds on a computer. */
const PAGE_TIMEOUT_MS = 3 * 60_000;
const SAVE_TIMEOUT_MS = 5 * 60_000;

export type OcrFailure =
  | WorkerOcrFailure
  | RunFailure
  /** The engine or a language model could not be downloaded or started. */
  | "load"
  | "no-text";

export class OcrRunError extends Error {
  constructor(readonly reason: OcrFailure) {
    super(`OCR failed: ${reason}`);
    this.name = "OcrRunError";
  }
}

export interface OcrResult {
  /** The text of each requested page, in the requested order. */
  pages: ExtractedPage[];
  /** 0-based pages that already had text and were left alone. */
  skipped: number[];
  /** 0-based pages whose text is likely to have mistakes. */
  hardToRead: number[];
  /** Null when every page already had text, so there was nothing to add. */
  pdf: { blob: Blob; pageCount: number } | null;
}

export type OcrProgress =
  /** Downloading and starting the engine. */
  | { step: "loading"; percent: number }
  | { step: "reading"; percent: number; page: number; total: number }
  | { step: "saving"; percent: number };

export interface OcrJob {
  /** 0-based pages. Repeats are read once. */
  indices: readonly number[];
  languages: readonly OcrLanguageCode[];
  /** Also read pages that already have text. */
  readAll: boolean;
}

/** How much of the progress bar the first and last steps take. */
const LOADING_PERCENT = 5;
const SAVING_PERCENT = 95;

export function runOcr(file: Blob, job: OcrJob, onProgress: (progress: OcrProgress) => void): WorkerRun<OcrResult> {
  const cleanups: (() => void)[] = [];
  let ended = false;
  let stop: (error: OcrRunError) => void = () => {};
  /** Ends the run early: when the visitor cancels, or the engine crashes. */
  const stopped = new Promise<never>((_, reject) => {
    stop = reject;
  });
  /** Runs `free` when the run ends, or at once if it already has. */
  const cleanUpWith = (free: () => void) => {
    if (ended) free();
    else cleanups.push(free);
  };
  const report = (progress: OcrProgress) => {
    if (!ended) onProgress(progress);
  };

  async function read(): Promise<OcrResult> {
    const preview = await openPreview(file, { ownWorker: true });
    cleanUpWith(preview.destroy);
    const unique = [...new Set(job.indices)];
    const texts = new Map<number, string>();
    const words: OcrPage[] = [];
    const skipped: number[] = [];
    const hardToRead: number[] = [];
    let engine: Engine | null = null;

    for (const [done, index] of unique.entries()) {
      if (ended) break;
      const progress = (fraction: number) =>
        report({
          step: "reading",
          percent: LOADING_PERCENT + ((done + fraction) / unique.length) * (SAVING_PERCENT - LOADING_PERCENT),
          page: done + 1,
          total: unique.length,
        });
      const existing = job.readAll ? "" : await preview.readText(index);
      if (existing !== "") {
        texts.set(index, existing);
        skipped.push(index);
        progress(1);
        continue;
      }
      if (!engine) {
        report({ step: "loading", percent: 0 });
        engine = await startEngine(job.languages, cleanUpWith, stop);
      }
      progress(0);
      const { text, hardToRead: hard, ...page } = await engine.read(preview, index, progress);
      texts.set(index, text);
      if (hard) hardToRead.push(index);
      words.push({ index, ...page });
    }

    const pages = job.indices.map((index) => ({ index, text: texts.get(index) ?? "" }));
    if (words.length === 0) return { pages, skipped, hardToRead, pdf: null };
    if (words.every(({ lines }) => lines.length === 0)) throw new OcrRunError("no-text");
    report({ step: "saving", percent: SAVING_PERCENT });
    const saving = runSave(file, words, (fraction) =>
      report({ step: "saving", percent: SAVING_PERCENT + fraction * (100 - SAVING_PERCENT) }),
    );
    cleanUpWith(saving.cancel);
    return { pages, skipped, hardToRead, pdf: await saving.result };
  }

  const result = Promise.race([read(), stopped])
    .catch((error: unknown) => {
      throw new OcrRunError(failureOf(error));
    })
    .finally(() => {
      ended = true;
      for (const free of cleanups) free();
    });
  return { result, cancel: () => stop(new OcrRunError("cancelled")) };
}

interface Engine {
  read: (
    preview: PdfPreview,
    index: number,
    onProgress: (fraction: number) => void,
  ) => Promise<Omit<OcrPage, "index"> & { text: string; hardToRead: boolean }>;
}

async function startEngine(
  languages: readonly OcrLanguageCode[],
  cleanUpWith: (free: () => void) => void,
  crash: (error: OcrRunError) => void,
): Promise<Engine> {
  let onPageProgress: (fraction: number) => void = () => {};
  const origin = window.location.origin;

  const tesseract = await withTimeout(
    new Promise<Tesseract>((resolve, reject) => {
      createWorker([...languages], undefined, {
        // Everything defaults to a CDN, so each path must be set.
        workerPath: `${origin}${ASSETS}/worker.min.js`,
        corePath: `${origin}${ASSETS}/core`,
        langPath: `${origin}${ASSETS}/lang`,
        workerBlobURL: false,
        // Leaves nothing in IndexedDB. The browser's normal cache keeps the models.
        cacheMethod: "none",
        logger: ({ status, progress }) => {
          if (status === "recognizing text") onPageProgress(progress);
        },
        // createWorker itself never settles when a model cannot be downloaded.
        errorHandler: () => reject(new OcrRunError("load")),
      }).then(
        (worker) => {
          cleanUpWith(() => void worker.terminate());
          resolve(worker);
        },
        () => reject(new OcrRunError("load")),
      );
    }),
    LOAD_TIMEOUT_MS,
    "load",
  );
  // tesseract.js does not report a worker that crashes while reading (usually out of memory).
  const { worker } = tesseract as unknown as { worker: Worker };
  worker.addEventListener("error", () => crash(new OcrRunError("worker")));

  return {
    async read(preview, index, onProgress) {
      const { picture, width, height } = await preview.renderForReading(index);
      onPageProgress = onProgress;
      const { data } = await withTimeout(
        // Pictures are at most 300 dpi. Saying so stops the engine from guessing.
        tesseract.recognize(picture, { rotateAuto: true, user_defined_dpi: "300" } as object, { text: false, blocks: true }),
        PAGE_TIMEOUT_MS,
        "timeout",
      );
      return { width, height, angle: data.rotateRadians ?? 0, ...pageWords(data.blocks ?? []) };
    },
  };
}

function runSave(file: Blob, pages: OcrPage[], onProgress: (fraction: number) => void) {
  return runInWorker<OcrResponse, { blob: Blob; pageCount: number }>({
    // The literal new URL(...) lets the bundler find and emit the worker file.
    createWorker: () => new Worker(new URL("../../workers/ocr.worker.ts", import.meta.url), { type: "module" }),
    prepare: async () => {
      const buffer = await file.arrayBuffer();
      const request: OcrRequest = { type: "ocr", file: buffer, pages };
      return { request, transfer: [buffer] };
    },
    isResponse: isOcrResponse,
    onMessage: (message) => {
      if (message.type === "progress") onProgress(message.done / message.total);
      if (message.type === "error") return { error: new OcrRunError(message.reason) };
      if (message.type !== "done") return undefined;
      return { value: { blob: new Blob([message.file], { type: "application/pdf" }), pageCount: message.pageCount } };
    },
    makeError: (reason) => new OcrRunError(reason),
    timeoutMs: SAVE_TIMEOUT_MS,
  });
}

async function withTimeout<T>(work: Promise<T>, timeoutMs: number, reason: OcrFailure): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new OcrRunError(reason)), timeoutMs);
  });
  try {
    return await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

function failureOf(error: unknown): OcrFailure {
  if (error instanceof OcrRunError) return error.reason;
  if (error instanceof ThumbnailError) {
    return error.reason === "password" || error.reason === "certificate" ? "encrypted" : error.reason;
  }
  // tesseract.js rejects with plain strings. WebAssembly reports running out of memory in several ways.
  return error instanceof RangeError || /memory|out of bounds|abort/i.test(String(error)) ? "memory" : "unknown";
}
