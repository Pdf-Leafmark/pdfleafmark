// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Messages between the page and the remove-password Web Worker (workers/remove-password.worker.ts).
 * Both sides validate what they receive (AGENTS.md > Security > Code rules).
 */
import { isCount, isProgress, isRecord } from "./message-guards";
import type { RemovePasswordFailure } from "./remove-password";

export interface RemovePasswordRequest {
  type: "remove-password";
  /** The protected PDF. Transferred, not copied. */
  file: ArrayBuffer;
  /** "" for a file that opens without a password. Stays in memory and ends with the worker. */
  password: string;
}

export type WorkerRemovePasswordFailure =
  | RemovePasswordFailure
  /** qpdf itself could not be loaded, e.g. offline. */
  | "load"
  | "unknown";

export type RemovePasswordResponse =
  | { type: "progress"; done: number; total: number }
  | { type: "done"; file: ArrayBuffer; pageCount: number }
  | { type: "error"; reason: WorkerRemovePasswordFailure };

const FAILURES: readonly unknown[] = [
  "wrong-password",
  "encrypted",
  "invalid",
  "memory",
  "load",
  "unknown",
] satisfies WorkerRemovePasswordFailure[];

export function isRemovePasswordRequest(data: unknown): data is RemovePasswordRequest {
  return (
    isRecord(data) &&
    data.type === "remove-password" &&
    data.file instanceof ArrayBuffer &&
    typeof data.password === "string"
  );
}

export function isRemovePasswordResponse(data: unknown): data is RemovePasswordResponse {
  if (!isRecord(data)) return false;
  switch (data.type) {
    case "progress":
      return isProgress(data);
    case "done":
      return data.file instanceof ArrayBuffer && isCount(data.pageCount);
    case "error":
      return FAILURES.includes(data.reason);
    default:
      return false;
  }
}
