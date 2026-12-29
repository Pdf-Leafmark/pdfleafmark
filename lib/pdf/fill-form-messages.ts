// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Messages between the page and the form Web Worker (workers/fill-form.worker.ts).
 * Both sides validate what they receive (AGENTS.md > Security > Code rules).
 */
import type { FormField } from "@/lib/form/fields";
import type { FieldAnswer, FillFormFailure } from "./fill-form";
import type { FormData, FormFailure } from "./form-fields";
import { isCount, isProgress, isRecord } from "./message-guards";

export type FillFormRequest =
  | { type: "read"; file: ArrayBuffer }
  | {
      type: "fill";
      /** The source PDF. Transferred, not copied. */
      file: ArrayBuffer;
      /** PNGs that answers refer to by index. Transferred, not copied. */
      pictures: ArrayBuffer[];
      answers: readonly FieldAnswer[];
      lock: boolean;
    };

export type WorkerFormFailure = FormFailure | FillFormFailure | "memory" | "unknown";

export type FillFormResponse =
  | { type: "form"; form: FormData }
  | { type: "progress"; done: number; total: number }
  | { type: "done"; file: ArrayBuffer; pageCount: number }
  | { type: "error"; reason: WorkerFormFailure };

const FAILURES: readonly unknown[] = [
  "no-fields",
  "xfa",
  "too-many",
  "range",
  "image",
  "encrypted",
  "invalid",
  "memory",
  "unknown",
] satisfies WorkerFormFailure[];

const isText = (value: unknown): value is string => typeof value === "string";
const isFlag = (value: unknown): value is boolean => typeof value === "boolean";
const isListOf = (value: unknown, check: (one: unknown) => boolean): boolean => Array.isArray(value) && value.every(check);
const isAnswer = (value: unknown): boolean => isText(value) || isListOf(value, isText);
const isSizeOf = (value: unknown, sides: readonly string[]): boolean =>
  isRecord(value) && sides.every((side) => Number.isFinite(value[side]));
const isNumberOrNull = (value: unknown): boolean => value === null || Number.isFinite(value);

export function isFillFormRequest(data: unknown): data is FillFormRequest {
  if (!isRecord(data) || !(data.file instanceof ArrayBuffer)) return false;
  if (data.type === "read") return true;
  const { pictures, answers, lock } = data;
  if (data.type !== "fill" || !isFlag(lock) || !Array.isArray(pictures)) return false;
  const isPicture = (index: unknown) => isCount(index) && index < pictures.length;
  return (
    pictures.every((picture) => picture instanceof ArrayBuffer) &&
    isListOf(
      answers,
      (one) =>
        isRecord(one) && isText(one.id) && isAnswer(one.answer) && (one.pictures === undefined || isListOf(one.pictures, isPicture)),
    )
  );
}

export function isFillFormResponse(data: unknown): data is FillFormResponse {
  if (!isRecord(data)) return false;
  switch (data.type) {
    case "form":
      return isFormData(data.form);
    case "progress":
      return isProgress(data);
    case "done":
      return data.file instanceof ArrayBuffer && isCount(data.pageCount);
    default:
      return data.type === "error" && FAILURES.includes(data.reason);
  }
}

function isFormData(form: unknown): form is FormData {
  if (!isRecord(form)) return false;
  const { fields, answers, pages, covered, calculated, signed } = form;
  return (
    isListOf(pages, (page) => isSizeOf(page, ["width", "height"])) &&
    isListOf(fields, (field) => isField(field, (pages as unknown[]).length)) &&
    isRecord(answers) &&
    Object.values(answers).every(isAnswer) &&
    isListOf(covered, isText) &&
    isFlag(calculated) &&
    isFlag(signed)
  );
}

/** What each type of field has besides the common entries. */
const OWN_ENTRIES: Record<FormField["type"], (field: Record<string, unknown>) => boolean> = {
  text: (f) =>
    [f.multiline, f.password, f.comb].every(isFlag) &&
    isNumberOrNull(f.maxLength) &&
    ["left", "center", "right"].includes(f.align as string) &&
    (f.dateFormat === null || isText(f.dateFormat)) &&
    isLook(f),
  check: () => true,
  radio: () => true,
  dropdown: (f) => isFlag(f.custom) && isOptions(f.options) && isLook(f),
  list: (f) => isFlag(f.multiple) && isOptions(f.options) && isLook(f),
  signature: (f) => isFlag(f.signed),
};

const isLook = ({ fontSize, color }: Record<string, unknown>) =>
  isNumberOrNull(fontSize) && isText(color) && /^#[0-9a-f]{6}$/.test(color);

const isOptions = (options: unknown) => isListOf(options, (one) => isRecord(one) && isText(one.value) && isText(one.label));

function isField(field: unknown, pageCount: number): boolean {
  if (!isRecord(field) || !isText(field.type) || !Object.hasOwn(OWN_ENTRIES, field.type)) return false;
  return (
    [field.id, field.name, field.label].every(isText) &&
    [field.required, field.readOnly, field.undrawn].every(isFlag) &&
    isListOf(
      field.widgets,
      (widget) =>
        isRecord(widget) &&
        isCount(widget.page) &&
        widget.page < pageCount &&
        isSizeOf(widget.rect, ["x", "y", "width", "height"]) &&
        [widget.option, widget.optionLabel].every((text) => text === undefined || isText(text)) &&
        [undefined, 90, 180, 270].includes(widget.turned as undefined),
    ) &&
    OWN_ENTRIES[field.type as FormField["type"]](field)
  );
}
