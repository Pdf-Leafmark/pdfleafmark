// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Reads and fills in forms in a dedicated Web Worker (workers/fill-form.worker.ts), in the browser
 * only. The worker's lifecycle (timeout, cancel, terminate) lives in worker-run.ts. File bytes
 * are transferred to the worker and back; nothing is sent over the network.
 */
import { emptyAnswer, isFilled, sameAnswer, shownText, type Answer, type Answers, type FormField } from "@/lib/form/fields";
import { fitsBuiltInFont } from "@/lib/form/win-ansi";
import type { FieldAnswer } from "@/lib/pdf/fill-form";
import {
  isFillFormResponse,
  type FillFormRequest,
  type FillFormResponse,
  type WorkerFormFailure,
} from "@/lib/pdf/fill-form-messages";
import type { FormData } from "@/lib/pdf/form-fields";
import { drawAnswer, type WrittenField } from "./field-pictures";
import { runInWorker, type MessageOutcome, type RunFailure, type WorkerRun } from "./worker-run";

const READ_TIMEOUT_MS = 60_000;
const FILL_TIMEOUT_MS = 5 * 60_000;

export type FormRunFailure = WorkerFormFailure | RunFailure;

export class FormRunError extends Error {
  constructor(readonly reason: FormRunFailure) {
    super(`Form failed: ${reason}`);
    this.name = "FormRunError";
  }
}

function runForm<T>(
  timeoutMs: number,
  prepare: () => Promise<{ request: FillFormRequest; transfer: Transferable[] }>,
  onMessage: (message: Exclude<FillFormResponse, { type: "error" }>) => MessageOutcome<T>,
): WorkerRun<T> {
  return runInWorker<FillFormResponse, T>({
    // The literal new URL(...) lets the bundler find and emit the worker file.
    createWorker: () => new Worker(new URL("../../workers/fill-form.worker.ts", import.meta.url), { type: "module" }),
    prepare,
    isResponse: isFillFormResponse,
    onMessage: (message) => (message.type === "error" ? { error: new FormRunError(message.reason) } : onMessage(message)),
    makeError: (reason) => new FormRunError(reason),
    timeoutMs,
  });
}

/** Finds the fields of a form. Rejects with a FormRunError. */
export function runReadForm(file: Blob): WorkerRun<FormData> {
  return runForm(
    READ_TIMEOUT_MS,
    async () => {
      const bytes = await file.arrayBuffer();
      return { request: { type: "read", file: bytes }, transfer: [bytes] };
    },
    (message) => (message.type === "form" ? { value: message.form } : undefined),
  );
}

export interface FillFormJob {
  form: FormData;
  answers: Answers;
  /** The PNG of a signature. */
  picture: (id: string) => Blob;
  lock: boolean;
}

/** Only what changed, so that the rest of the form keeps its own look. */
function toWrite({ form, answers, lock }: FillFormJob): { field: FormField; answer: Answer }[] {
  return form.fields.flatMap((field): { field: FormField; answer: Answer }[] => {
    const before = form.answers[field.id] ?? emptyAnswer(field);
    const answer = answers[field.id] ?? emptyAnswer(field);
    if (field.type === "signature") return isFilled(answer) ? [{ field, answer }] : [];
    // Fields without a picture of their answer would disappear when they are locked.
    return !sameAnswer(before, answer) || (lock && field.undrawn) ? [{ field, answer }] : [];
  });
}

/** Whether the PDF's built-in font can write all that a field shows. */
const isWritable = (field: WrittenField, answer: Answer): boolean =>
  fitsBuiltInFont(field.type === "list" ? field.options.map(({ label }) => label).join("") : shownText(field, String(answer)));

async function buildRequest(file: Blob, job: FillFormJob): Promise<Extract<FillFormRequest, { type: "fill" }>> {
  const blobs: Blob[] = [];
  const answers: FieldAnswer[] = [];
  for (const { field, answer } of toWrite(job)) {
    const { id } = field;
    if (field.type === "signature") {
      answers.push({ id, answer: "", pictures: [blobs.push(job.picture(String(answer))) - 1] });
    } else if (field.type === "check" || field.type === "radio" || isWritable(field, answer)) {
      answers.push({ id, answer });
    } else {
      const pictures: number[] = [];
      for (const widget of field.widgets) pictures.push(blobs.push(await drawAnswer(field, answer, widget)) - 1);
      answers.push({ id, answer, pictures });
    }
  }
  return {
    type: "fill",
    file: await file.arrayBuffer(),
    pictures: await Promise.all(blobs.map((blob) => blob.arrayBuffer())),
    answers,
    lock: job.lock,
  };
}

/** @param onProgress Receives a fraction from 0 to 1. */
export function runFillForm(
  file: Blob,
  job: FillFormJob,
  onProgress: (fraction: number) => void,
): WorkerRun<{ blob: Blob; pageCount: number }> {
  return runForm(
    FILL_TIMEOUT_MS,
    async () => {
      const request = await buildRequest(file, job);
      return { request, transfer: [request.file, ...request.pictures] };
    },
    (message) => {
      if (message.type === "progress") onProgress(message.done / message.total);
      if (message.type !== "done") return undefined;
      return { value: { blob: new Blob([message.file], { type: "application/pdf" }), pageCount: message.pageCount } };
    },
  );
}
