// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Messages between the page and the organize Web Worker (workers/organize.worker.ts).
 * Both sides validate what they receive (AGENTS.md > Security > Code rules).
 */
import { ROTATIONS, type OrganizeFailure, type OrganizePage, type Rotation } from "./organize";

export interface OrganizeRequest {
  type: "organize";
  /** The source PDF. Transferred, not copied. */
  file: ArrayBuffer;
  /** The output's pages, in order. */
  pages: OrganizePage[];
}

/** Failures the worker can report: the organize step's own, plus running out of memory or an unexpected error. */
export type WorkerOrganizeFailure = OrganizeFailure | "memory" | "unknown";

export type OrganizeResponse =
  | { type: "progress"; done: number; total: number }
  | { type: "done"; file: ArrayBuffer; pageCount: number; sourcePageCount: number }
  | { type: "error"; reason: WorkerOrganizeFailure };

const FAILURES: readonly WorkerOrganizeFailure[] = ["empty", "range", "encrypted", "invalid", "memory", "unknown"];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

const isCount = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 0;

const isRotation = (value: unknown): value is Rotation => ROTATIONS.includes(value as Rotation);

function isOrganizePage(value: unknown): value is OrganizePage {
  if (!isRecord(value) || !isRotation(value.rotate)) return false;
  if (value.kind === "page") return isCount(value.source);
  if (value.kind === "blank") return isCount(value.sizeOf);
  return false;
}

export function isOrganizeRequest(data: unknown): data is OrganizeRequest {
  return (
    isRecord(data) &&
    data.type === "organize" &&
    data.file instanceof ArrayBuffer &&
    Array.isArray(data.pages) &&
    data.pages.every(isOrganizePage)
  );
}

export function isOrganizeResponse(data: unknown): data is OrganizeResponse {
  if (!isRecord(data)) return false;
  switch (data.type) {
    case "progress":
      return isCount(data.done) && isCount(data.total) && data.done <= data.total && data.total > 0;
    case "done":
      return data.file instanceof ArrayBuffer && isCount(data.pageCount) && isCount(data.sourcePageCount);
    case "error":
      return FAILURES.includes(data.reason as WorkerOrganizeFailure);
    default:
      return false;
  }
}
