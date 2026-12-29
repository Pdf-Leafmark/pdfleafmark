// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Web Worker that reads the form in a PDF or fills it in, so large files never freeze the page.
 * Started per run by lib/browser/fill-form-client.ts and terminated afterwards, which frees all of
 * its memory. It makes no network requests.
 */
import { FillFormError, fillForm } from "@/lib/pdf/fill-form";
import {
  isFillFormRequest,
  type FillFormRequest,
  type FillFormResponse,
  type WorkerFormFailure,
} from "@/lib/pdf/fill-form-messages";
import { FormError, readForm } from "@/lib/pdf/form-fields";
import { ownBuffer } from "@/lib/pdf/own-buffer";

// Typed as Worker to avoid pulling the "webworker" lib into a project that uses "dom".
const scope = self as unknown as Worker;
const reply = (message: FillFormResponse, transfer: Transferable[] = []) => scope.postMessage(message, transfer);

function failureReason(error: unknown): WorkerFormFailure {
  if (error instanceof FormError || error instanceof FillFormError) return error.reason;
  // Failed allocations surface as RangeError ("Array buffer allocation failed", "Invalid array length").
  return error instanceof RangeError ? "memory" : "unknown";
}

async function run(request: FillFormRequest) {
  const source = new Uint8Array(request.file);
  if (request.type === "read") {
    reply({ type: "form", form: await readForm(source) });
    return;
  }
  const pictures = request.pictures.map((picture) => new Uint8Array(picture));
  const { bytes, pageCount } = await fillForm(source, request.answers, pictures, {
    lock: request.lock,
    onProgress: (done, total) => reply({ type: "progress", done, total }),
  });
  const file = ownBuffer(bytes);
  reply({ type: "done", file, pageCount }, [file]);
}

scope.addEventListener("message", async ({ data }: MessageEvent<unknown>) => {
  if (!isFillFormRequest(data)) return; // ignore anything that is not ours
  try {
    await run(data);
  } catch (error) {
    reply({ type: "error", reason: failureReason(error) });
  }
});
