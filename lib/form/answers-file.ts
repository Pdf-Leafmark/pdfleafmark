// SPDX-License-Identifier: AGPL-3.0-only
/**
 * The file that visitors can keep their answers in. Pure TypeScript.
 *
 * It is not encrypted, so passwords and signatures are left out. A file that is opened can come
 * from anyone: only answers that fit a field of the open form are used, and only as plain text.
 */
import { isRecord } from "@/lib/pdf/message-guards";
import { isFillable, isFilled, takesAnswer, type Answer, type Answers, type FormField } from "./fields";

const FORMAT = "pdf-form-answers";
const VERSION = 1;

export const MAX_ANSWERS_BYTES = 5 * 1024 * 1024;

/** Whether an answer can be kept in a file. Without a name it could not be matched again. */
const canKeep = (field: FormField): boolean =>
  isFillable(field) && field.name !== "" && field.type !== "signature" && !(field.type === "text" && field.password);

/** The fields whose answers go into the file. */
export const keptFields = (fields: readonly FormField[], answers: Answers): FormField[] =>
  fields.filter((field) => canKeep(field) && isFilled(answers[field.id]));

export function writeAnswersFile(fields: readonly FormField[], answers: Answers): string {
  const kept = keptFields(fields, answers).map(({ id, name, type }) => ({ name, type, value: answers[id] }));
  return `${JSON.stringify({ format: FORMAT, version: VERSION, answers: kept }, null, 2)}\n`;
}

export interface ImportedAnswers {
  /** Only the answers that fit. */
  answers: Answers;
  matched: number;
  /** How many answers the file has. */
  total: number;
}

/** Finds the answers in a file that fit a form, or returns null if it is not an answers file. */
export function readAnswersFile(text: string, fields: readonly FormField[]): ImportedAnswers | null {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(data) || data.format !== FORMAT || data.version !== VERSION || !Array.isArray(data.answers)) return null;

  const known = new Map(fields.filter(canKeep).map((field) => [`${field.type} ${field.name}`, field]));
  const found = new Map<string, Answer>();
  for (const entry of data.answers as unknown[]) {
    if (!isRecord(entry) || typeof entry.name !== "string" || typeof entry.type !== "string") continue;
    const field = known.get(`${entry.type} ${entry.name}`);
    const { value } = entry;
    if (!field || !isAnswer(value) || !takesAnswer(field, value)) continue;
    found.set(field.id, value);
  }
  return { answers: Object.fromEntries(found), matched: found.size, total: data.answers.length };
}

const isAnswer = (value: unknown): value is Answer =>
  typeof value === "string" || (Array.isArray(value) && value.every((one) => typeof one === "string"));
