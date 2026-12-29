"use client";

import { useEffect, useState } from "react";
import type { FormRunFailure } from "@/lib/browser/fill-form-client";
import type { WorkerRun } from "@/lib/browser/worker-run";
import type { FormData } from "@/lib/pdf/form-fields";

export type FormState =
  | { status: "loading" }
  | { status: "ready"; form: FormData }
  | { status: "error"; reason: FormRunFailure | "load" };

const LOADING: FormState = { status: "loading" };

/** Finds the fields of the opened PDF, in a Web Worker. */
export function useFormData(file: File | null): FormState {
  const [state, setState] = useState<FormState>(LOADING);

  useEffect(() => {
    if (!file) return;
    let closed = false;
    let run: WorkerRun<FormData> | null = null;
    const finish = (next: FormState) => {
      if (!closed) setState(next);
    };
    void (async () => {
      let client: typeof import("@/lib/browser/fill-form-client");
      try {
        // Loaded on first use only, which keeps it (and its worker) out of the initial page load.
        client = await import("@/lib/browser/fill-form-client");
      } catch {
        finish({ status: "error", reason: "load" });
        return;
      }
      if (closed) return;
      run = client.runReadForm(file);
      try {
        finish({ status: "ready", form: await run.result });
      } catch (error) {
        finish({ status: "error", reason: error instanceof client.FormRunError ? error.reason : "unknown" });
      }
    })();
    return () => {
      closed = true;
      run?.cancel();
      setState(LOADING);
    };
  }, [file]);

  return state;
}
