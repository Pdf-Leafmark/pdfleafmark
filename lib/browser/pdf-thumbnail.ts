/**
 * Renders a small preview of a PDF's first page, in the browser only.
 *
 * Import this module with `await import(...)` so pdf.js is loaded only when a file is
 * selected, never in the initial page bundle (AGENTS.md > Performance).
 *
 * Security (AGENTS.md > Security):
 * - pdf.js parses the file in its own Web Worker, served from our origin.
 * - pdf.js 6 has no eval code path, and nothing here enables PDF scripting or XFA.
 * - Requires pdfjs-dist >= 4.2.67 (CVE-2024-4367). The lockfile pins 6.x.
 * - The file never leaves the browser: pdf.js gets the bytes directly, and its only
 *   network requests are same-origin GETs for fonts and decoders in /vendor/.
 */
import { GlobalWorkerOptions, PDFWorker, getDocument, version } from "pdfjs-dist";

const ASSETS = `/vendor/pdfjs-${version}/`;
GlobalWorkerOptions.workerSrc = `${ASSETS}pdf.worker.min.mjs`;

// One parsing worker shared by all files, so the 1 MB worker script loads once.
// It is replaced only when a file times out, because that is the only way to stop it.
let sharedWorker: PDFWorker | null = null;
function worker(): PDFWorker {
  if (!sharedWorker || sharedWorker.destroyed) sharedWorker = new PDFWorker();
  return sharedWorker;
}
function killWorker() {
  sharedWorker?.destroy();
  sharedWorker = null;
}

export type ThumbnailFailure = "password" | "invalid" | "timeout";

export class ThumbnailError extends Error {
  constructor(readonly reason: ThumbnailFailure) {
    super(`Could not render thumbnail: ${reason}`);
    this.name = "ThumbnailError";
  }
}

export interface Thumbnail {
  /** blob: URL of a PNG. The caller must revoke it with URL.revokeObjectURL. */
  url: string;
  width: number;
  height: number;
  pageCount: number;
}

interface Options {
  /** Width of the bitmap in device pixels. */
  width: number;
  /** Gives up after this long, so a hostile file cannot keep the worker busy forever. */
  timeoutMs?: number;
}

export async function renderThumbnail(file: Blob, { width, timeoutMs = 20_000 }: Options): Promise<Thumbnail> {
  const data = new Uint8Array(await file.arrayBuffer());
  const task = getDocument({
    data,
    worker: worker(),
    cMapUrl: `${ASSETS}cmaps/`,
    standardFontDataUrl: `${ASSETS}standard_fonts/`,
    wasmUrl: `${ASSETS}wasm/`,
    iccUrl: `${ASSETS}iccs/`,
    enableXfa: false,
    // Use the bytes we have; never fetch the document over the network.
    disableRange: true,
    disableStream: true,
  });

  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new ThumbnailError("timeout")), timeoutMs);
  });

  try {
    return await Promise.race([render(task.promise, width), timeout]);
  } catch (error) {
    if (error instanceof ThumbnailError) {
      if (error.reason === "timeout") killWorker();
      throw error;
    }
    const name = error instanceof Error ? error.name : "";
    throw new ThumbnailError(name === "PasswordException" ? "password" : "invalid");
  } finally {
    clearTimeout(timer);
    // Frees this document in the worker. The shared worker itself stays alive.
    void task.destroy();
  }
}

async function render(documentPromise: ReturnType<typeof getDocument>["promise"], width: number): Promise<Thumbnail> {
  const pdf = await documentPromise;
  const page = await pdf.getPage(1);
  const base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: width / base.width });

  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));
  // White background: many PDFs assume paper, and transparent pages look broken.
  await page.render({ canvas, viewport, background: "#ffffff" }).promise;

  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("toBlob failed"))), "image/png"),
  );
  // Release the canvas memory right away (matters on iOS Safari).
  canvas.width = 0;
  canvas.height = 0;

  return { url: URL.createObjectURL(blob), width: viewport.width, height: viewport.height, pageCount: pdf.numPages };
}
