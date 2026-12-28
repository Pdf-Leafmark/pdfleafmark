// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Saves a copy of a protected PDF without its password and restrictions. Pure TypeScript on top
 * of qpdf, with no DOM or React code, so it runs in a Web Worker in the browser and in Node for
 * unit tests.
 *
 * qpdf rewrites the file object by object, so pages, forms, bookmarks and metadata stay as they
 * are. It does not guess passwords: a file that needs one can only be opened with it.
 */
import type { Qpdf, QpdfRun } from "./qpdf";

export type RemovePasswordFailure =
  /** The file needs a password, and this is not it. */
  | "wrong-password"
  /** Protected in a way that has no password, e.g. with a certificate. */
  | "encrypted"
  /** The file is damaged or is not a PDF. */
  | "invalid"
  | "memory";

export class RemovePasswordError extends Error {
  constructor(readonly reason: RemovePasswordFailure) {
    super(`Remove password failed: ${reason}`);
    this.name = "RemovePasswordError";
  }
}

export interface RemovePasswordOptions {
  /** Called with a percentage while the new file is written. */
  onProgress?: (done: number, total: number) => void;
}

export interface RemovePasswordResult {
  bytes: Uint8Array;
  pageCount: number;
}

const INPUT = "/input.pdf";
const OUTPUT = "/output.pdf";
const PASSWORD = "/password";

/** @param password "" for a file that opens without one and only has restrictions. */
export function removePassword(
  qpdf: Qpdf,
  input: Uint8Array,
  password: string,
  { onProgress }: RemovePasswordOptions = {},
): RemovePasswordResult {
  const written: string[] = [];
  const write = (path: string, data: Uint8Array) => {
    written.push(path);
    qpdf.files.writeFile(path, data);
  };
  try {
    write(INPUT, input);
    let failure: RemovePasswordFailure = "wrong-password";
    for (const candidate of passwordBytes(password)) {
      write(PASSWORD, candidate);
      const result = qpdf.run(
        ["--decrypt", "--progress", "--password-mode=bytes", `--password-file=${PASSWORD}`, INPUT, OUTPUT],
        (line) => {
          const percent = /write progress: (\d+)%$/.exec(line)?.[1];
          if (percent) onProgress?.(Number(percent), 100);
        },
      );
      if (succeeded(result)) {
        written.push(OUTPUT);
        return { bytes: qpdf.files.readFile(OUTPUT), pageCount: countPages(qpdf) };
      }
      failure = failureOf(result);
      if (failure !== "wrong-password") break;
    }
    throw new RemovePasswordError(failure);
  } finally {
    for (const path of new Set(written)) qpdf.files.unlink(path);
  }
}

/**
 * The password as the bytes a PDF may store it in: UTF-8 in current files, one byte per letter
 * in older ones. The two differ only for letters such as "é".
 */
function passwordBytes(password: string): Uint8Array[] {
  const utf8 = new TextEncoder().encode(password);
  const codes = Array.from(password, (letter) => letter.codePointAt(0)!);
  const differs = codes.some((code) => code > 0x7f) && codes.every((code) => code <= 0xff);
  return differs ? [utf8, Uint8Array.from(codes)] : [utf8];
}

const succeeded = ({ code }: QpdfRun) => code === 0 || code === 3;

function failureOf({ lines }: QpdfRun): RemovePasswordFailure {
  const text = lines.join("\n");
  if (/invalid password/.test(text)) return "wrong-password";
  if (/unsupported encryption/i.test(text)) return "encrypted";
  if (/bad_alloc|out of memory/i.test(text)) return "memory";
  return "invalid";
}

function countPages(qpdf: Qpdf): number {
  const result = qpdf.run(["--show-npages", OUTPUT]);
  const count = Number(result.lines.find((line) => /^\d+$/.test(line)));
  // qpdf can rewrite a damaged file that has no readable pages. That is not a useful result.
  if (!succeeded(result) || !(count > 0)) throw new RemovePasswordError("invalid");
  return count;
}
