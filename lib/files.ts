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

/**
 * Most bytes the compress tool accepts in total. Files are compressed one at a time, so the peak
 * depends on the largest one; the total matters because the results and their ZIP are kept.
 */
export const MAX_COMPRESS_BYTES = 300 * 1024 * 1024;

/** Largest file the watermark tool accepts. The worker holds the input, pdf-lib's object model and the output at once; same budget as rotate. */
export const MAX_WATERMARK_BYTES = 300 * 1024 * 1024;

/** Largest file the page number tool accepts. The worker holds the input, pdf-lib's object model and the output at once; same budget as watermark. */
export const MAX_PAGE_NUMBERS_BYTES = 300 * 1024 * 1024;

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

/** Most bytes the images-to-pdf tool accepts in total. The worker holds the images and the output at once; same budget as merge. */
export const MAX_IMAGES_TO_PDF_BYTES = 300 * 1024 * 1024;

/** Each image has a tile with a preview, and more would make the page slow. */
export const MAX_IMAGE_COUNT = 500;

/** Images that can be put in a PDF. Browsers leave out the type of files they don't know, such as HEIC. */
const IMAGE_TYPES = ["jpeg", "png", "webp", "gif", "bmp", "avif", "heic", "heif"].map((type) => `image/${type}`);
const IMAGE_NAMES = /\.(jpe?g|jfif|png|webp|gif|bmp|avif|hei[cf])$/i;

/** The images to add to the ones already there, and what to tell the user about the others. */
export function pickImages<T extends FileLike & { size: number }>(
  files: readonly T[],
  already: readonly { size: number }[],
): { fits: T[]; error: string | null } {
  const isImage = ({ type, name }: T) => IMAGE_TYPES.includes(type.toLowerCase()) || IMAGE_NAMES.test(name);
  const used = already.reduce((sum, { size }) => sum + size, 0);
  const others = files.filter((file) => !isImage(file));
  const { fits, tooBig } = partitionBySizeLimit(files.filter(isImage), used, MAX_IMAGES_TO_PDF_BYTES);
  const room = Math.max(0, MAX_IMAGE_COUNT - already.length);
  const names = (list: readonly T[]) => list.map((file) => file.name).join(", ");
  const problems: string[] = [];
  if (others.length > 0) {
    const are = others.length === 1 ? "is not an image this tool can use, so it was" : "are not images this tool can use, so they were";
    problems.push(`${names(others)} ${are} not added. Choose JPG, PNG, WebP, GIF, BMP or AVIF files.`);
  }
  if (tooBig.length > 0) {
    problems.push(
      `${names(tooBig)} ${tooBig.length === 1 ? "was" : "were"} not added: the images together would be over ${formatFileSize(MAX_IMAGES_TO_PDF_BYTES)}, the most this tool can hold in a browser tab. Make several PDFs, then merge them.`,
    );
  }
  if (fits.length > room) {
    problems.push(`Only ${MAX_IMAGE_COUNT} images fit in one go, so ${fits.length - room} were not added. Make several PDFs, then merge them.`);
  }
  return { fits: fits.slice(0, room), error: problems.length > 0 ? problems.join(" ") : null };
}

/** Largest file the extract tool accepts. pdf.js holds the whole input in memory; same budget as the other tools. */
export const MAX_EXTRACT_BYTES = 300 * 1024 * 1024;

/** Largest file the OCR tool accepts. Pages are read one at a time, but the worker that adds the text holds the input, pdf-lib's object model and the output at once; same budget as rotate. */
export const MAX_OCR_BYTES = 300 * 1024 * 1024;

/** Largest file the images tool accepts. pdf.js holds the whole input in memory and pages are drawn one at a time; same budget as extract. */
export const MAX_IMAGES_BYTES = 300 * 1024 * 1024;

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

/**
 * The PDFs to add to a tool that takes several, and what to tell the user about the others.
 * @param verb What the tool does, e.g. "merge".
 */
export function pickPdfs<T extends FileLike & { size: number }>(
  files: readonly T[],
  usedBytes: number,
  limit: number,
  verb: string,
): { fits: T[]; error: string | null } {
  const { pdfs, rejected } = partitionPdfFiles(files);
  const { fits, tooBig } = partitionBySizeLimit(pdfs, usedBytes, limit);
  const problems: string[] = [];
  if (rejected.length > 0) {
    const names = rejected.map((f) => f.name).join(", ");
    problems.push(
      rejected.length === 1
        ? `${names} is not a PDF, so it was not added. Choose files that end in .pdf.`
        : `${rejected.length} files are not PDFs, so they were not added (${names}). Choose files that end in .pdf.`,
    );
  }
  if (tooBig.length > 0) {
    const names = tooBig.map((f) => f.name).join(", ");
    const action = `${verb.charAt(0).toUpperCase()}${verb.slice(1)}`;
    problems.push(
      `${names} ${tooBig.length === 1 ? "was" : "were"} not added: the files together would be over ${formatFileSize(limit)}, the most this tool can ${verb} in a browser tab. ${action} in smaller groups instead.`,
    );
  }
  return { fits, error: problems.length > 0 ? problems.join(" ") : null };
}
