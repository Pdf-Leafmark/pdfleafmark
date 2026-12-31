/**
 * Renders small previews of PDF pages, in the browser only: the first page of a file
 * (`renderThumbnail`, used by merge) or any page of an opened file (`openPreview`, used by split).
 * `openPreview` can also read a page's text (used by extract-text and ocr) and where it is (annotate),
 * make a sharp picture of a page to run OCR on, and draw a page at any size (pdf-to-images).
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
import {
  AnnotationMode,
  GlobalWorkerOptions,
  PDFWorker,
  Util,
  getDocument,
  version,
  type PDFDocumentProxy,
  type PDFPageProxy,
} from "pdfjs-dist";
import { readingScale } from "@/lib/ocr/page-words";
import { allowsCopy, pageText } from "@/lib/pdf/extract-text";
import type { PageSize } from "@/lib/pdf/rotate-plan";
import type { MeasuredRun } from "@/lib/pdf/text-markup";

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

export type ThumbnailFailure =
  | "password"
  /** Protected with a certificate or an unknown method, so no password can open it. */
  | "certificate"
  | "invalid"
  | "timeout"
  /** The browser could not make a picture this large. */
  | "memory";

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
  /** True when the PDF opens without a password but is protected, usually with restrictions. */
  encrypted: boolean;
}

interface Options {
  /** Width of the bitmap in device pixels. */
  width: number;
  /** Gives up after this long, so a hostile file cannot keep the worker busy forever. */
  timeoutMs?: number;
}

export async function renderThumbnail(file: Blob, { width, timeoutMs = 20_000 }: Options): Promise<Thumbnail> {
  const task = openTask(new Uint8Array(await file.arrayBuffer()));
  try {
    return await withTimeout(
      (async () => {
        const pdf = await task.promise;
        const encrypted = (await pdf.getPermissions()) !== null;
        return { ...(await renderPage(pdf, 0, width)), pageCount: pdf.numPages, encrypted };
      })(),
      timeoutMs,
    );
  } finally {
    // Frees this document in the worker. The shared worker itself stays alive.
    void task.destroy();
  }
}

/** A page rendered to a PNG. */
export interface PagePreview {
  /** blob: URL of a PNG. The caller must revoke it with URL.revokeObjectURL. */
  url: string;
  width: number;
  height: number;
  /** Pixels for each point of the page. */
  scale: number;
}

/** A page rendered to a PNG that is sharp enough to read text from. */
export interface PagePicture {
  picture: Blob;
  width: number;
  height: number;
}

/** How to draw a page that is saved as an image. */
export interface PageDrawing {
  /** Pixels for each point of the page. */
  scale: number;
  /** Size of the canvas in pixels. */
  width: number;
  height: number;
  /** Leaves out the white paper. */
  transparent: boolean;
}

/** An opened PDF whose pages can be rendered one by one. Call `destroy` when done with it. */
export interface PdfPreview {
  pageCount: number;
  /** True when the PDF opens without a password but is protected, usually with restrictions. */
  encrypted: boolean;
  /** False when the PDF's own settings forbid copying its text. */
  canCopy: boolean;
  /** Reads a page's text (0-based), "" when it has none. Rejects with a ThumbnailError. */
  readText: (index: number) => Promise<string>;
  /** Finds a page's horizontal text (0-based). Rejects with a ThumbnailError. */
  readRuns: (index: number) => Promise<MeasuredRun[]>;
  /** Every page's size as shown, in points; null for a page that cannot be read. Rejects with a ThumbnailError. */
  pageSizes: () => Promise<(PageSize | null)[]>;
  /**
   * Renders a page (0-based) at `width` device pixels, without the annotations in `hidden` (their pdf.js ids).
   * Rejects with a ThumbnailError.
   */
  renderPage: (index: number, width: number, hidden?: readonly string[]) => Promise<PagePreview>;
  /** Renders a page (0-based) for OCR. Also works while the tab is in the background. Rejects with a ThumbnailError. */
  renderForReading: (index: number) => Promise<PagePicture>;
  /**
   * Draws a page (0-based) as it looks on screen. Also works while the tab is in the background. The caller
   * must free the canvas with `freeCanvas`. Rejects with a ThumbnailError.
   */
  drawPage: (index: number, drawing: PageDrawing) => Promise<HTMLCanvasElement>;
  destroy: () => void;
}

interface PreviewOptions {
  timeoutMs?: number;
  /**
   * Parses the file in a worker of its own. For long jobs: when a preview takes too long, the shared
   * worker is stopped, with everything else that uses it. In background tabs that happens easily.
   */
  ownWorker?: boolean;
}

/** Opens a PDF for previewing many pages. Rejects with a ThumbnailError. */
export async function openPreview(
  file: Blob,
  { timeoutMs = 20_000, ownWorker = false }: PreviewOptions = {},
): Promise<PdfPreview> {
  const data = new Uint8Array(await file.arrayBuffer());
  const own = ownWorker ? new PDFWorker() : null;
  const task = openTask(data, own ?? worker());
  const limited = <T,>(work: Promise<T>) => withTimeout(work, timeoutMs, own ? () => own.destroy() : killWorker);
  const destroy = () => void task.destroy().finally(() => own?.destroy());
  let pdf: PDFDocumentProxy;
  let permissions: Set<number> | null;
  try {
    pdf = await limited(task.promise);
    // pdf.js returns null only for a PDF that is not encrypted.
    permissions = await limited(pdf.getPermissions());
  } catch (error) {
    destroy();
    throw error;
  }
  return {
    pageCount: pdf.numPages,
    encrypted: permissions !== null,
    canCopy: allowsCopy(permissions),
    readText: (index) => limited(readPageText(pdf, index)),
    readRuns: (index) => limited(readRuns(pdf, index)),
    pageSizes: () => limited(readPageSizes(pdf)),
    renderPage: (index, width, hidden) => limited(renderPage(pdf, index, width, hidden)),
    renderForReading: (index) => limited(renderForReading(pdf, index)),
    drawPage: (index, drawing) => limited(drawPage(pdf, index, drawing)),
    destroy,
  };
}

function openTask(data: Uint8Array, parser: PDFWorker = worker()) {
  return getDocument({
    data,
    worker: parser,
    cMapUrl: `${ASSETS}cmaps/`,
    standardFontDataUrl: `${ASSETS}standard_fonts/`,
    wasmUrl: `${ASSETS}wasm/`,
    iccUrl: `${ASSETS}iccs/`,
    enableXfa: false,
    // Use the bytes we have; never fetch the document over the network.
    disableRange: true,
    disableStream: true,
  });
}

/**
 * Gives up after `timeoutMs`, so a hostile file cannot keep the worker busy forever (killing
 * the worker is the only way to stop it), and turns pdf.js errors into ThumbnailErrors.
 */
async function withTimeout<T>(work: Promise<T>, timeoutMs: number, stop: () => void = killWorker): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new ThumbnailError("timeout")), timeoutMs);
  });
  try {
    return await Promise.race([work, timeout]);
  } catch (error) {
    if (error instanceof ThumbnailError) {
      if (error.reason === "timeout") stop();
      throw error;
    }
    throw new ThumbnailError(openFailure(error));
  } finally {
    clearTimeout(timer);
  }
}

function openFailure(error: unknown): ThumbnailFailure {
  if (!(error instanceof Error)) return "invalid";
  if (error.name === "PasswordException") return "password";
  // pdf.js has no error type for this, only these messages.
  return /^(unknown encryption method|unsupported encryption algorithm)/.test(error.message) ? "certificate" : "invalid";
}

async function readPageText(pdf: PDFDocumentProxy, index: number): Promise<string> {
  const page = await pdf.getPage(index + 1);
  const { items } = await page.getTextContent();
  // Frees the page's parsed resources; matters when a long document is read page by page.
  page.cleanup();
  return pageText(items.filter((item) => "str" in item));
}

/** Longer pieces of text are measured evenly, because each character costs a measurement. */
const MAX_MEASURED = 500;

/** Where a page's text is, as shown, in points. Text that is turned on the page is left out. */
async function readRuns(pdf: PDFDocumentProxy, index: number): Promise<MeasuredRun[]> {
  const page = await pdf.getPage(index + 1);
  const viewport = page.getViewport({ scale: 1 });
  const { items, styles } = await page.getTextContent();
  page.cleanup();
  const context = document.createElement("canvas").getContext("2d");
  const unit = Math.hypot(viewport.transform[0], viewport.transform[1]);

  return items.flatMap((item): MeasuredRun[] => {
    if (!("str" in item) || item.str.trim() === "") return [];
    const [a, b, c, d, x, baseline] = Util.transform(viewport.transform, item.transform) as number[];
    const size = Math.hypot(c, d);
    const upright = a > 0 && d < 0 && Math.abs(b) < 0.02 * a;
    if (!upright) return [];
    const { str: text } = item;
    const width = item.width * unit;
    // pdf.js gives the width of the whole piece. A similar font tells how it is divided.
    if (context) context.font = `100px ${styles[item.fontName]?.fontFamily ?? "sans-serif"}`;
    const total = context && text.length <= MAX_MEASURED ? context.measureText(text).width : 0;
    const ends = Array.from({ length: text.length }, (_, i) =>
      total > 0 ? (context!.measureText(text.slice(0, i + 1)).width / total) * width : ((i + 1) / text.length) * width,
    );
    return [{ text, x, baseline, size, width, rtl: item.dir === "rtl", ends }];
  });
}

async function readPageSizes(pdf: PDFDocumentProxy): Promise<(PageSize | null)[]> {
  const sizes: (PageSize | null)[] = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    try {
      // The viewport includes the page's own rotation.
      const { width, height } = (await pdf.getPage(n)).getViewport({ scale: 1 });
      sizes.push({ width, height });
    } catch {
      sizes.push(null);
    }
  }
  return sizes;
}

async function renderPage(
  pdf: PDFDocumentProxy,
  index: number,
  width: number,
  hidden: readonly string[] = [],
): Promise<PagePreview> {
  for (const id of hidden) pdf.annotationStorage.setValue(id, { noView: true });
  const page = await pdf.getPage(index + 1);
  const base = page.getViewport({ scale: 1 });
  const scale = width / base.width;
  const viewport = page.getViewport({ scale });
  const annotationMode = hidden.length > 0 ? AnnotationMode.ENABLE_STORAGE : AnnotationMode.ENABLE;
  const { picture } = await toPng(page, scale, { annotationMode });
  return { url: URL.createObjectURL(picture), width: viewport.width, height: viewport.height, scale };
}

async function renderForReading(pdf: PDFDocumentProxy, index: number): Promise<PagePicture> {
  const page = await pdf.getPage(index + 1);
  const scale = readingScale(page.getViewport({ scale: 1 }));
  // Browsers pause animation frames in background tabs, and pdf.js waits for them unless it prints.
  return toPng(page, scale, { annotationMode: AnnotationMode.ENABLE, intent: "print" });
}

async function drawPage(
  pdf: PDFDocumentProxy,
  index: number,
  { scale, width, height, transparent }: PageDrawing,
): Promise<HTMLCanvasElement> {
  const page = await pdf.getPage(index + 1);
  await printWhatIsShown(pdf, page);
  const { canvas, context } = newCanvas(width, height);
  try {
    await page.render({
      // With its own `canvas` option, pdf.js always makes an opaque picture.
      canvas: null,
      canvasContext: context,
      viewport: page.getViewport({ scale }),
      background: transparent ? "rgba(0,0,0,0)" : "#ffffff",
      // As in renderForReading: only printing goes on in background tabs.
      intent: "print",
      annotationMode: AnnotationMode.ENABLE_STORAGE,
      optionalContentConfigPromise: shownLayers(pdf),
    }).promise;
  } catch (error) {
    freeCanvas(canvas);
    throw error;
  }
  page.cleanup();
  return canvas;
}

/** The "print" flag of an annotation (PDF 32000-1, table 165). */
const PRINT_FLAG = 4;

/** Some annotations are only for the screen and some only for paper. Makes printing use the ones for the screen. */
async function printWhatIsShown(pdf: PDFDocumentProxy, page: PDFPageProxy) {
  const all = await page.getAnnotations({ intent: "any" });
  if (all.length === 0) return;
  const shown = new Set((await page.getAnnotations({ intent: "display" })).map(({ id }) => id));
  for (const { id, annotationFlags } of all) {
    const prints = (annotationFlags & PRINT_FLAG) !== 0;
    if (prints !== shown.has(id)) pdf.annotationStorage.setValue(id, { noPrint: prints });
  }
}

/** Layers can also be only for the screen or only for paper. Makes printing use the ones for the screen. */
async function shownLayers(pdf: PDFDocumentProxy) {
  const [layers, onScreen] = await Promise.all([
    pdf.getOptionalContentConfig({ intent: "print" }),
    pdf.getOptionalContentConfig({ intent: "display" }),
  ]);
  for (const [id, { visible }] of onScreen) layers.setVisibility(id, visible, false);
  return layers;
}

/** A canvas to draw on. Throws a ThumbnailError if the browser refuses one this large. */
export function newCanvas(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new ThumbnailError("memory");
  return { canvas, context };
}

/** Gives a canvas's memory back right away (matters on iOS Safari). */
export function freeCanvas(canvas: HTMLCanvasElement) {
  canvas.width = 0;
  canvas.height = 0;
}

async function toPng(
  page: PDFPageProxy,
  scale: number,
  options: { annotationMode: number; intent?: "print" },
): Promise<PagePicture> {
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement("canvas");
  const width = Math.max(1, Math.floor(viewport.width));
  const height = Math.max(1, Math.floor(viewport.height));
  canvas.width = width;
  canvas.height = height;
  // White background: many PDFs assume paper, and transparent pages look broken.
  await page.render({ canvas, viewport, background: "#ffffff", ...options }).promise;

  const picture = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("toBlob failed"))), "image/png"),
  );
  freeCanvas(canvas);
  // Frees the page's parsed resources; matters when a long document is previewed page by page.
  page.cleanup();

  return { picture, width, height };
}
