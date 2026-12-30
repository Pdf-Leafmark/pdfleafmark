import { formatFileSize } from "./format";

/** Minimal shape of a selected file, so this module works without the DOM `File` type in tests. */
export interface FileLike {
  name: string;
  type: string;
}

/**
 * Cheap first check that a selected file looks like a PDF, based on its MIME type or extension.
 * The real check happens when the file is parsed; this only catches obvious mistakes early.
 */
export function looksLikePdf(file: FileLike): boolean {
  return file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
}

/** Splits files into the ones that look like PDFs and the ones that do not. */
export function partitionPdfFiles<T extends FileLike>(files: readonly T[]): { pdfs: T[]; rejected: T[] } {
  const pdfs: T[] = [];
  const rejected: T[] = [];
  for (const file of files) (looksLikePdf(file) ? pdfs : rejected).push(file);
  return { pdfs, rejected };
}

/**
 * The PDF to open in a tool that takes one at a time, and what to tell the user, if anything.
 * @param does What the tool does, e.g. "organizes".
 */
export function pickOnePdf<T extends FileLike & { size: number }>(
  files: readonly T[],
  limit: number,
  does: string,
): { file: T | null; error: string | null } {
  const { pdfs, rejected } = partitionPdfFiles(files);
  const file = pdfs[0];
  if (!file) {
    const names = rejected.map((f) => f.name).join(", ");
    return { file: null, error: `${names} ${rejected.length === 1 ? "is" : "are"} not a PDF. Choose a file that ends in .pdf.` };
  }
  if (file.size > limit) {
    return {
      file: null,
      error: `${file.name} is over ${formatFileSize(limit)}, the largest file this tool can open in a browser tab. Try a smaller file.`,
    };
  }
  return {
    file,
    error: files.length > 1 ? `This tool ${does} one PDF at a time, so only ${file.name} was opened.` : null,
  };
}

/** Returns a copy of `items` with the item at `from` moved to `to`. Out-of-range moves return an unchanged copy. */
export function moveItem<T>(items: readonly T[], from: number, to: number): T[] {
  const copy = [...items];
  if (from < 0 || from >= copy.length || to < 0 || to >= copy.length || from === to) return copy;
  const [item] = copy.splice(from, 1);
  copy.splice(to, 0, item);
  return copy;
}

/**
 * Most bytes the merge tool accepts in total. pdf-lib holds the inputs, its object model and
 * the output in memory at once, so the real peak is a few times this. 300 MB keeps that within
 * what phones and Safari allow a tab (AGENTS.md: be honest about browser limits).
 */
export const MAX_MERGE_BYTES = 300 * 1024 * 1024;

/**
 * Largest file the split tool accepts. The worker holds the input, pdf-lib's object model, every
 * output and the ZIP at once, so the peak is a few times this; same budget as merge.
 */
export const MAX_SPLIT_BYTES = 300 * 1024 * 1024;

/** Largest file the organize tool accepts. The worker holds the input, pdf-lib's object model and the output at once; same budget as split. */
export const MAX_ORGANIZE_BYTES = 300 * 1024 * 1024;

/** Largest file the rotate tool accepts. The worker holds the input, pdf-lib's object model and the output at once; same budget as organize. */
export const MAX_ROTATE_BYTES = 300 * 1024 * 1024;

/**
 * Largest file the remove-password tool accepts. qpdf holds the input, its working copy and the
 * output at once, about four times the file, inside WebAssembly's 2 GB limit.
 */
export const MAX_REMOVE_PASSWORD_BYTES = 300 * 1024 * 1024;

/** Largest file the watermark tool accepts. The worker holds the input, pdf-lib's object model and the output at once; same budget as rotate. */
export const MAX_WATERMARK_BYTES = 300 * 1024 * 1024;

/** Largest file the annotate tool accepts. The worker holds the input, pdf-lib's object model and the output at once; same budget as watermark. */
export const MAX_ANNOTATE_BYTES = 300 * 1024 * 1024;

/** Largest file the fill tool accepts. The worker holds the input, pdf-lib's object model and the output at once; same budget as annotate. */
export const MAX_FILL_FORM_BYTES = 300 * 1024 * 1024;

/** Largest image file that can be added to a PDF. Far more than any logo or signature needs. */
export const MAX_IMAGE_BYTES = 20 * 1024 * 1024;

/** Why a file can't be used as an image and what to do next, or null if it looks fine. */
export function imageFileError(file: FileLike & { size: number }): string | null {
  const looksRight = file.type ? ["image/png", "image/jpeg"].includes(file.type) : /\.(png|jpe?g)$/i.test(file.name);
  if (!looksRight) return `${file.name} is not a PNG or JPG image. Choose a file that ends in .png or .jpg.`;
  if (file.size > MAX_IMAGE_BYTES) {
    return `${file.name} is over ${formatFileSize(MAX_IMAGE_BYTES)}. Choose a smaller image.`;
  }
  return null;
}

/** Largest file the extract tool accepts. pdf.js holds the whole input in memory; same budget as the other tools. */
export const MAX_EXTRACT_BYTES = 300 * 1024 * 1024;

/** Largest file the OCR tool accepts. Pages are read one at a time, but the worker that adds the text holds the input, pdf-lib's object model and the output at once; same budget as rotate. */
export const MAX_OCR_BYTES = 300 * 1024 * 1024;

/**
 * Splits newly selected files into those that fit under `limit` together with `usedBytes`
 * already selected, and those that do not. Files are taken in order; once one does not fit,
 * later ones are still tried, so a small file after a huge one is still accepted.
 */
export function partitionBySizeLimit<T extends { size: number }>(
  files: readonly T[],
  usedBytes: number,
  limit: number,
): { fits: T[]; tooBig: T[] } {
  const fits: T[] = [];
  const tooBig: T[] = [];
  let total = usedBytes;
  for (const file of files) {
    if (total + file.size <= limit) {
      fits.push(file);
      total += file.size;
    } else {
      tooBig.push(file);
    }
  }
  return { fits, tooBig };
}
