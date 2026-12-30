// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Makes a PDF smaller. Pure TypeScript on top of qpdf and pdf-lib, with no DOM or React code: the
 * browser's image encoder is passed in, so it runs in a Web Worker and in Node for unit tests.
 *
 * qpdf repacks the file's data without loss, then turns uncompressed images into JPEGs. Then every
 * JPEG is saved again with fewer pixels and a lower quality. Pages, text, fonts, links, bookmarks
 * and form fields are never redrawn or removed.
 */
import type { PDFDocument } from "pdf-lib";
import { findJpegImages, makeImageSheet, replaceImage, takeConvertedImages, type Reencode } from "./compress-images";
import { GREY_ONLY, LADDER, MAX_TRIES, isSmaller, searchLadder, type CompressOptions, type ImageSettings } from "./compress-plan";
import { loadSourcePdf } from "./load";
import { countPages, failureOf, progressPercent, succeeded, type Qpdf } from "./qpdf";

export type CompressFailure =
  /** Protected with a password, a certificate or restrictions. */
  | "encrypted"
  /** The file is damaged or is not a PDF. */
  | "invalid"
  | "memory";

export class CompressError extends Error {
  constructor(readonly reason: CompressFailure) {
    super(`Compress failed: ${reason}`);
    this.name = "CompressError";
  }
}

export interface CompressResult {
  /** Null if the file can't be made smaller and nothing else was asked for. */
  bytes: Uint8Array | null;
  pageCount: number;
}

type Progress = (fraction: number) => void;

const INPUT = "/input.pdf";
const SHEET = "/images.pdf";
const EDITED = "/edited.pdf";
const OUTPUT = "/output.pdf";

/** Packs small objects together and compresses everything again, as tightly as possible. */
const REPACK = ["--object-streams=generate", "--recompress-flate", "--compression-level=9"];
/** Moves pictures out of the page contents, so they can be changed like any other image. */
const EXTERNALIZE = "--externalize-inline-images";
/** Turns uncompressed images into JPEGs, where that is smaller. */
const TO_JPEG = "--optimize-images";
/** Lowest quality for that step. High, because the images are saved once more. */
const MIN_FIRST_QUALITY = 85;
const NO_METADATA = ["--remove-metadata", "--remove-info"];

/** A part of the whole progress, from `from` to `to`. */
const part =
  (progress: Progress, from: number, to: number): Progress =>
  (fraction) =>
    progress(from + (to - from) * fraction);

export async function compressPdf(
  qpdf: Qpdf,
  input: Uint8Array,
  options: CompressOptions,
  reencode: Reencode,
  onProgress: Progress = () => {},
): Promise<CompressResult> {
  const { images, targetBytes, grayscale, removeMetadata } = options;
  const metadata = removeMetadata ? NO_METADATA : [];
  try {
    qpdf.files.writeFile(INPUT, input);
    refuseEncrypted(qpdf);

    // The same for every level, so a stronger one is never larger than "light".
    const changesImages = images !== null || targetBytes !== null || grayscale;
    const repackArgs = [...REPACK, ...metadata, ...(changesImages ? [EXTERNALIZE] : [])];
    const repacked = rewrite(qpdf, INPUT, repackArgs, part(onProgress, 0, 0.3));
    const smallest = (result: Uint8Array) => (!grayscale && repacked.length <= result.length ? repacked : result);

    const save = async (prepared: Prepared, settings: ImageSettings, progress: Progress) => {
      const edited = await saveImages(prepared, settings, grayscale, reencode, part(progress, 0, 0.8));
      qpdf.files.writeFile(EDITED, edited);
      return rewrite(qpdf, EDITED, ["--object-streams=generate"], part(progress, 0.8, 1));
    };
    const change = async (settings: ImageSettings, progress: Progress) =>
      save(await prepareImages(qpdf, repacked, settings.quality, part(progress, 0, 0.2)), settings, part(progress, 0.2, 1));
    const withoutLoss = async (progress: Progress) => (grayscale ? change(GREY_ONLY, progress) : repacked);

    let bytes: Uint8Array;
    if (targetBytes !== null) {
      bytes = await withoutLoss(part(onProgress, 0.3, 0.5));
      if (bytes.length > targetBytes) {
        const prepared = await prepareImages(qpdf, repacked, MIN_FIRST_QUALITY, part(onProgress, 0.5, 0.6));
        const share = 0.4 / MAX_TRIES;
        // Without images every step gives the same result.
        const steps = prepared.images.length > 0 ? LADDER : LADDER.slice(-1);
        const best = await searchLadder(
          steps,
          (settings, tries) => save(prepared, settings, part(onProgress, 0.6 + tries * share, 0.6 + (tries + 1) * share)),
          (result) => result.length <= targetBytes,
        );
        bytes = smallest(best);
      }
    } else if (images) {
      bytes = smallest(await change(images, part(onProgress, 0.3, 1)));
    } else {
      bytes = await withoutLoss(part(onProgress, 0.3, 1));
    }

    qpdf.files.writeFile(OUTPUT, bytes);
    const pageCount = countPages(qpdf, OUTPUT);
    // qpdf can rewrite a damaged file that has no readable pages. That is not a useful result.
    if (pageCount === null) throw new CompressError("invalid");
    onProgress(1);
    const wanted = grayscale || removeMetadata || isSmaller(input.length, bytes.length);
    return { bytes: wanted ? bytes : null, pageCount };
  } finally {
    for (const path of [INPUT, SHEET, EDITED, OUTPUT]) discard(qpdf, path);
  }
}

/** The files only exist after the step that writes them. */
function discard({ files }: Qpdf, path: string) {
  try {
    files.unlink(path);
  } catch {
    // It was never written.
  }
}

/** qpdf would keep the protection, and pdf-lib can't change a protected file. */
function refuseEncrypted(qpdf: Qpdf) {
  const result = qpdf.run(["--is-encrypted", INPUT]);
  // 0 means yes. Anything else means no, or that the file could not be opened at all.
  if (result.code === 0 || ["wrong-password", "encrypted"].includes(failureOf(result))) {
    throw new CompressError("encrypted");
  }
}

function rewrite(qpdf: Qpdf, path: string, args: readonly string[], progress: Progress): Uint8Array {
  const result = qpdf.run([...args, "--progress", path, OUTPUT], (line) => {
    const percent = progressPercent(line);
    if (percent !== null) progress(percent / 100);
  });
  if (!succeeded(result)) {
    const failure = failureOf(result);
    throw new CompressError(failure === "wrong-password" ? "encrypted" : failure);
  }
  return qpdf.files.readFile(OUTPUT);
}

/**
 * With a quality, qpdf also reads images that hold a JPEG inside another format, and gives up on
 * all of them if one is broken. Without one it skips those and uses a medium quality for the
 * others. Null if that fails too, which leaves the images as they are.
 */
function convertSheet(qpdf: Qpdf, quality: number, progress: Progress): Uint8Array | null {
  const jpegQuality = `--jpeg-quality=${Math.max(MIN_FIRST_QUALITY, quality)}`;
  for (const args of [[TO_JPEG, jpegQuality], [TO_JPEG]]) {
    try {
      return rewrite(qpdf, SHEET, args, progress);
    } catch (error) {
      if (!(error instanceof CompressError) || error.reason !== "invalid") throw error;
    }
  }
  return null;
}

/** Turns images that are not JPEGs into JPEGs, once each, however many pages show them. */
async function convertImages(qpdf: Qpdf, doc: PDFDocument, quality: number, progress: Progress) {
  const images = await makeImageSheet(doc);
  if (images.sources.length === 0) return;
  qpdf.files.writeFile(SHEET, await images.sheet.save({ useObjectStreams: false }));
  const bytes = convertSheet(qpdf, quality, progress);
  const converted = bytes && (await loadSourcePdf(bytes));
  if (converted && "doc" in converted) takeConvertedImages(doc, images, converted.doc);
}

interface Prepared {
  doc: PDFDocument;
  images: ReturnType<typeof findJpegImages>;
}

async function prepareImages(qpdf: Qpdf, bytes: Uint8Array, quality: number, progress: Progress): Promise<Prepared> {
  const loaded = await loadSourcePdf(bytes);
  if ("failure" in loaded) throw new CompressError(loaded.failure);
  try {
    await convertImages(qpdf, loaded.doc, quality, progress);
    return { doc: loaded.doc, images: findJpegImages(loaded.doc) };
  } catch (error) {
    if (error instanceof RangeError || error instanceof WebAssembly.RuntimeError || error instanceof CompressError) throw error;
    // The page tree or an image description is broken.
    throw new CompressError("invalid");
  }
}

/** Always starts from the original images, so trying several settings does not add up their losses. */
async function saveImages(
  { doc, images }: Prepared,
  settings: ImageSettings,
  grayscale: boolean,
  reencode: Reencode,
  progress: Progress,
): Promise<Uint8Array> {
  for (const [index, image] of images.entries()) {
    await replaceImage(doc, image, settings, grayscale, reencode);
    progress((index + 1) / images.length);
  }
  return doc.save({ useObjectStreams: false, addDefaultPage: false, updateFieldAppearances: false });
}
