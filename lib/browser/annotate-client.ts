// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Runs an annotate job in a dedicated Web Worker (workers/annotate.worker.ts), in the browser
 * only. The worker's lifecycle (timeout, cancel, terminate) lives in worker-run.ts. File bytes
 * are transferred to the worker and back; nothing is sent over the network.
 */
import type { Item, TextItem } from "@/lib/annotate/items";
import {
  isAnnotateResponse,
  type AnnotateRequest,
  type AnnotateResponse,
  type WorkerAnnotateFailure,
} from "@/lib/pdf/annotate-messages";
import type { Annotation, PageAnnotations } from "@/lib/pdf/annotations";
import { drawTextItem, type FontFace } from "./annotation-pictures";
import { loadMarkFont } from "./watermark-image";
import { runInWorker, type MessageOutcome, type RunFailure, type WorkerRun } from "./worker-run";

const TIMEOUT_MS = 5 * 60_000;

export class AnnotateRunError extends Error {
  constructor(readonly reason: WorkerAnnotateFailure | RunFailure) {
    super(`Annotate failed: ${reason}`);
    this.name = "AnnotateRunError";
  }
}

export interface AnnotateJob {
  items: readonly Item[];
  /** Width in points of a page as shown (0-based). */
  pageWidth: (page: number) => number;
  /** The PNG of an image or signature. */
  picture: (id: string) => Blob;
  face: (item: TextItem) => FontFace;
}

interface AnnotateRunResult {
  blob: Blob;
  pageCount: number;
}

/** Draws the texts and sorts the annotations by page. A picture used twice is sent once. */
async function buildRequest(file: Blob, { items, pageWidth, picture, face }: AnnotateJob): Promise<AnnotateRequest> {
  const blobs: Blob[] = [];
  const known = new Map<string, number>();
  const pages = new Map<number, Annotation[]>();

  const pictureIndex = (id: string): number => {
    const index = known.get(id) ?? blobs.push(picture(id)) - 1;
    known.set(id, index);
    return index;
  };

  async function toAnnotation(item: Item): Promise<Annotation> {
    if ("picture" in item) return { ...item, picture: pictureIndex(item.picture) };
    if (item.kind !== "text") return item;
    const font = face(item);
    await loadMarkFont({ ...font, text: item.text, color: item.color });
    const { blob, rect } = await drawTextItem(item, font);
    return { ...item, ...rect, picture: blobs.push(blob) - 1 };
  }

  for (const item of items) {
    const annotation = await toAnnotation(item);
    pages.set(item.page, [...(pages.get(item.page) ?? []), annotation]);
  }
  return {
    type: "annotate",
    file: await file.arrayBuffer(),
    pictures: await Promise.all(blobs.map((blob) => blob.arrayBuffer())),
    pages: [...pages].map(([index, annotations]): PageAnnotations => ({ index, width: pageWidth(index), annotations })),
  };
}

/** @param onProgress Receives a fraction from 0 to 1. */
export function runAnnotate(
  file: Blob,
  job: AnnotateJob,
  onProgress: (fraction: number) => void,
): WorkerRun<AnnotateRunResult> {
  function onMessage(message: AnnotateResponse): MessageOutcome<AnnotateRunResult> {
    switch (message.type) {
      case "progress":
        onProgress(message.done / message.total);
        return undefined;
      case "error":
        return { error: new AnnotateRunError(message.reason) };
      case "done":
        return { value: { blob: new Blob([message.file], { type: "application/pdf" }), pageCount: message.pageCount } };
    }
  }

  return runInWorker<AnnotateResponse, AnnotateRunResult>({
    // The literal new URL(...) lets the bundler find and emit the worker file.
    createWorker: () => new Worker(new URL("../../workers/annotate.worker.ts", import.meta.url), { type: "module" }),
    prepare: async () => {
      const request = await buildRequest(file, job);
      return { request, transfer: [request.file, ...request.pictures] };
    },
    isResponse: isAnnotateResponse,
    onMessage,
    makeError: (reason) => new AnnotateRunError(reason),
    timeoutMs: TIMEOUT_MS,
  });
}
