// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Adds annotations to the pages of a PDF as standard PDF annotations, which other apps can select,
 * move and delete. Pure TypeScript on top of pdf-lib, with no DOM or React code, so it runs in a
 * Web Worker in the browser and in Node for unit tests.
 *
 * Every annotation carries its own drawing (appearance stream), so viewers show what the page
 * editor showed instead of drawing it their own way. The page's content, existing annotations,
 * links and form fields are left as they are. No author name or date is written.
 */
import {
  LineCapStyle,
  LineJoinStyle,
  PDFArray,
  PDFHexString,
  PDFName,
  PDFString,
  appendBezierCurve,
  closePath,
  concatTransformationMatrix,
  drawObject,
  fill,
  fillAndStroke,
  lineTo,
  moveTo,
  setFillingRgbColor,
  setGraphicsState,
  setLineCap,
  setLineJoin,
  setLineWidth,
  setStrokingRgbColor,
  stroke,
  type PDFDocument,
  type PDFImage,
  type PDFObject,
  type PDFOperator,
  type PDFPage,
  type PDFRef,
} from "pdf-lib";
import {
  NOTE_CARD,
  NOTE_COLOR,
  NOTE_ICON,
  NOTE_INK,
  RULE_POSITION,
  RULE_THICKNESS,
  arePageAnnotations,
  arrowHead,
  ellipseCurves,
  noteIcon,
  penCurves,
  type Annotation,
  type BoxAnnotation,
  type Curve,
  type LineAnnotation,
  type MarkupAnnotation,
  type NoteAnnotation,
  type PageAnnotations,
  type PenAnnotation,
  type PictureAnnotation,
  type Rect,
  type TextAnnotation,
} from "./annotations";
import { loadSourcePdf, type LoadFailure } from "./load";
import { shownSize, toPdfPoint, visibleBox, type Box, type Point } from "./page-geometry";
import { normaliseRotation, type Rotation } from "./rotation";
import { stampMatrix } from "./watermark-layout";

export type AnnotateFailure =
  /** Bad annotations or pages. The page checks these first, so this is a bug guard. */
  | "range"
  /** A picture is not a PNG that can be read. */
  | "image"
  | LoadFailure;

export class AnnotateError extends Error {
  constructor(readonly reason: AnnotateFailure) {
    super(`Annotate failed: ${reason}`);
    this.name = "AnnotateError";
  }
}

export interface AnnotateOptions {
  /** Called once the file is read and once more after saving: those are the slow steps. */
  onProgress?: (done: number, total: number) => void;
}

/** @param pictures PNGs that text, image and signature annotations refer to by index. */
export async function annotatePdf(
  bytes: Uint8Array,
  pictures: readonly Uint8Array[],
  pages: readonly PageAnnotations[],
  { onProgress }: AnnotateOptions = {},
): Promise<{ bytes: Uint8Array; pageCount: number }> {
  if (!arePageAnnotations(pages, pictures.length)) throw new AnnotateError("range");
  const loaded = await loadSourcePdf(bytes);
  if ("failure" in loaded) throw new AnnotateError(loaded.failure);
  const { doc, pageCount } = loaded;
  if (pages.some(({ index }) => index >= pageCount)) throw new AnnotateError("range");

  const images: PDFImage[] = [];
  try {
    for (const png of pictures) images.push(await doc.embedPng(png));
  } catch (error) {
    if (error instanceof RangeError) throw error; // out of memory, reported by the worker
    throw new AnnotateError("image");
  }
  onProgress?.(1, 2);

  try {
    const sheets = doc.getPages();
    for (const { index, width, annotations } of pages) {
      annotatePage(doc, sheets[index], width, images, annotations);
    }
    const saved = await doc.save();
    onProgress?.(2, 2);
    return { bytes: saved, pageCount };
  } catch (error) {
    if (error instanceof RangeError) throw error;
    // Broken page tree that only fails once it is followed.
    throw new AnnotateError("invalid");
  }
}

/**
 * Adds annotations to a page of an open document, and returns them.
 * @param width The width of the page as shown that the annotations were placed on.
 */
export function annotatePage(
  doc: PDFDocument,
  page: PDFPage,
  width: number,
  images: readonly PDFImage[],
  annotations: readonly Annotation[],
): readonly PDFRef[] {
  return new PageWriter(doc, page, width, images).write(annotations);
}

type Rgb = [number, number, number];
/** [left, bottom, right, top] in the page's own coordinates. */
type PdfRect = [number, number, number, number];

const rgb = (color: string): Rgb =>
  [1, 3, 5].map((i) => Number((Number.parseInt(color.slice(i, i + 2), 16) / 255).toFixed(4))) as Rgb;

const corners = ({ x, y, width, height }: Rect): [Point, Point, Point, Point] => [
  { x, y },
  { x: x + width, y },
  { x, y: y + height },
  { x: x + width, y: y + height },
];

interface Drawing {
  operators: PDFOperator[];
  rect: PdfRect;
  resources?: Record<string, PDFObject | Record<string, PDFRef>>;
}

/** Writes annotations for one page. */
class PageWriter {
  readonly #box: Box;
  readonly #rotation: Rotation;
  /** From the size the annotations were placed on to the page's real size. */
  readonly #scale: number;
  readonly #added: PDFRef[] = [];

  constructor(
    private readonly doc: PDFDocument,
    private readonly page: PDFPage,
    width: number,
    private readonly images: readonly PDFImage[],
  ) {
    this.#box = visibleBox(page);
    this.#rotation = normaliseRotation(page.getRotation().angle);
    this.#scale = shownSize(this.#box, this.#rotation).width / width;
  }

  write(annotations: readonly Annotation[]): readonly PDFRef[] {
    for (const annotation of annotations) this.#write(annotation);
    const { node } = this.page;
    const existing = node.lookup(PDFName.of("Annots"));
    // A new list, because pages can share one.
    const list = this.doc.context.obj([...(existing instanceof PDFArray ? existing.asArray() : []), ...this.#added]);
    node.set(PDFName.of("Annots"), list);
    return this.#added;
  }

  #write(annotation: Annotation) {
    switch (annotation.kind) {
      case "highlight":
      case "underline":
      case "strikethrough":
        return this.#markup(annotation);
      case "pen":
        return this.#pen(annotation);
      case "rectangle":
      case "ellipse":
        return this.#shape(annotation);
      case "line":
      case "arrow":
        return this.#line(annotation);
      case "note":
        return this.#note(annotation);
      case "text":
        return this.#text(annotation);
      case "image":
      case "signature":
        return this.#picture(annotation);
    }
  }

  #to({ x, y }: Point): [number, number] {
    return toPdfPoint({ x: x * this.#scale, y: y * this.#scale }, this.#box, this.#rotation);
  }

  /** The upright rectangle around points of the page as shown, with some space around it. */
  #around(points: readonly Point[], space = 0): PdfRect {
    let [left, bottom, right, top] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const point of points) {
      const [x, y] = this.#to(point);
      left = Math.min(left, x);
      bottom = Math.min(bottom, y);
      right = Math.max(right, x);
      top = Math.max(top, y);
    }
    const pad = space * this.#scale;
    return [left - pad, bottom - pad, right + pad, top + pad];
  }

  #polygon(points: readonly Point[]): PDFOperator[] {
    return points.map((point, i) => (i === 0 ? moveTo : lineTo)(...this.#to(point)));
  }

  #curves(start: Point, curves: readonly Curve[]): PDFOperator[] {
    return [
      moveTo(...this.#to(start)),
      ...curves.map(({ c1, c2, to }) => appendBezierCurve(...this.#to(c1), ...this.#to(c2), ...this.#to(to))),
    ];
  }

  #strokeStyle(color: string, thickness: number): PDFOperator[] {
    return [
      setStrokingRgbColor(...rgb(color)),
      setLineWidth(thickness * this.#scale),
      setLineCap(LineCapStyle.Round),
      setLineJoin(LineJoinStyle.Round),
    ];
  }

  /** Adds an annotation with its drawing. The drawing uses the page's own coordinates. */
  #add(subtype: string, { operators, rect, resources = {} }: Drawing, entries: Record<string, unknown>): PDFRef {
    const { context } = this.doc;
    const form = context.formXObject(operators, {
      BBox: context.obj(rect),
      Resources: context.obj(resources as Parameters<typeof context.obj>[0]),
    });
    return this.#register({
      Subtype: subtype,
      Rect: rect,
      F: 4, // print
      NM: PDFHexString.fromText(uniqueName()),
      AP: { N: context.register(form) },
      ...entries,
    });
  }

  #register(entries: Record<string, unknown>): PDFRef {
    const { context } = this.doc;
    const dict = context.obj({ Type: "Annot", P: this.page.ref, ...entries } as Parameters<typeof context.obj>[0]);
    const ref = context.register(dict as PDFObject);
    this.#added.push(ref);
    return ref;
  }

  #graphicsState(entries: Record<string, string | number>): Record<string, Record<string, PDFRef>> {
    const { context } = this.doc;
    return { ExtGState: { Look: context.register(context.obj({ Type: "ExtGState", ...entries })) } };
  }

  #markup({ kind, rects, color }: MarkupAnnotation) {
    const all = rects.flatMap(corners);
    const entries = { C: rgb(color), QuadPoints: all.flatMap((point) => this.#to(point)) };
    if (kind === "highlight") {
      const operators = [
        setGraphicsState("Look"),
        setFillingRgbColor(...rgb(color)),
        ...rects.flatMap((rect) => {
          const [a, b, c, d] = corners(rect);
          return [...this.#polygon([a, b, d, c]), closePath()];
        }),
        fill(),
      ];
      // Multiply keeps the text under the highlight dark.
      const drawing = { operators, rect: this.#around(all), resources: this.#graphicsState({ BM: "Multiply" }) };
      this.#add("Highlight", drawing, entries);
      return;
    }
    const operators = rects.flatMap(({ x, y, width, height }) => {
      const line = y + height * RULE_POSITION[kind];
      return [
        ...this.#strokeStyle(color, height * RULE_THICKNESS),
        setLineCap(LineCapStyle.Butt),
        ...this.#polygon([{ x, y: line }, { x: x + width, y: line }]),
        stroke(),
      ];
    });
    this.#add(kind === "underline" ? "Underline" : "StrikeOut", { operators, rect: this.#around(all) }, entries);
  }

  #pen({ points, color, thickness }: PenAnnotation) {
    const operators = [...this.#strokeStyle(color, thickness), ...this.#curves(points[0], penCurves(points)), stroke()];
    this.#add("Ink", { operators, rect: this.#around(points, thickness) }, {
      C: rgb(color),
      BS: { W: thickness * this.#scale },
      InkList: [points.flatMap((point) => this.#to(point))],
    });
  }

  #shape(shape: BoxAnnotation) {
    const { kind, color, thickness } = shape;
    const [a, b, c, d] = corners(shape);
    const { start, curves } = ellipseCurves(shape);
    const path = kind === "rectangle" ? this.#polygon([a, b, d, c]) : this.#curves(start, curves);
    const operators = [...this.#strokeStyle(color, thickness), ...path, closePath(), stroke()];
    this.#add(kind === "rectangle" ? "Square" : "Circle", { operators, rect: this.#around([a, d], thickness / 2) }, {
      C: rgb(color),
      BS: { W: thickness * this.#scale },
    });
  }

  #line(line: LineAnnotation) {
    const { kind, from, to, color, thickness } = line;
    const operators = [...this.#strokeStyle(color, thickness), ...this.#polygon([from, to])];
    const points = [from, to];
    if (kind === "arrow") {
      const [one, two] = arrowHead(line);
      operators.push(...this.#polygon([one, to, two]));
      points.push(one, two);
    }
    operators.push(stroke());
    this.#add("Line", { operators, rect: this.#around(points, thickness) }, {
      C: rgb(color),
      BS: { W: thickness * this.#scale },
      L: [...this.#to(from), ...this.#to(to)],
      LE: ["None", kind === "arrow" ? "OpenArrow" : "None"],
    });
  }

  /** The icon and the card are two annotations that point at each other, each with its own place. */
  #note(note: NoteAnnotation) {
    const { card, text, opacity } = note;
    const { sheet, writing } = noteIcon(note);
    const operators = [
      setGraphicsState("Look"),
      setFillingRgbColor(...rgb(NOTE_COLOR)),
      ...this.#strokeStyle(NOTE_INK, 1),
      ...this.#polygon(sheet),
      closePath(),
      fillAndStroke(),
      ...writing.flatMap((line) => [...this.#polygon(line), stroke()]),
    ];
    const rect = this.#around(corners({ x: note.x, y: note.y, width: NOTE_ICON, height: NOTE_ICON }), 1);
    const { context } = this.doc;
    const cardRef = context.nextRef();
    const icon = this.#add("Text", { operators, rect, resources: this.#graphicsState({ ca: opacity, CA: opacity }) }, {
      Name: "Note",
      C: rgb(NOTE_COLOR),
      CA: opacity,
      Contents: PDFHexString.fromText(text),
      Open: false,
      Popup: cardRef,
    });
    const cardRect = this.#around(corners({ ...card, ...NOTE_CARD }));
    context.assign(cardRef, context.obj({ Type: "Annot", Subtype: "Popup", P: this.page.ref, Rect: cardRect, Parent: icon, Open: false }));
    this.#added.push(cardRef);
  }

  /** The operators that draw a picture, upright on the page as shown. */
  #drawPicture(rect: Rect, picture: number, opacity: number): Drawing {
    const [width, height] = [rect.width * this.#scale, rect.height * this.#scale];
    const centre = { x: rect.x * this.#scale + width / 2, y: rect.y * this.#scale + height / 2 };
    return {
      operators: [
        setGraphicsState("Look"),
        concatTransformationMatrix(...stampMatrix({ ...centre, width, height }, 0, this.#box, this.#rotation)),
        drawObject("Picture"),
      ],
      rect: this.#around(corners(rect)),
      resources: {
        ...this.#graphicsState({ ca: opacity, CA: opacity }),
        XObject: { Picture: this.images[picture].ref },
      },
    };
  }

  #text(annotation: TextAnnotation) {
    const { text, color, size, picture } = annotation;
    // DA and BS are only used by apps that draw the text again after it is edited there.
    const look = `/Helv ${(size * this.#scale).toFixed(1)} Tf ${rgb(color).join(" ")} rg`;
    this.#add("FreeText", this.#drawPicture(annotation, picture, 1), {
      Contents: PDFHexString.fromText(text),
      DA: PDFString.of(look),
      BS: { W: 0 },
    });
  }

  #picture(annotation: PictureAnnotation) {
    const { picture, opacity } = annotation;
    this.#add("Stamp", this.#drawPicture(annotation, picture, opacity), { CA: opacity });
  }
}

/** Tells annotations apart, also from those added in an earlier run. */
function uniqueName(): string {
  return [...crypto.getRandomValues(new Uint32Array(3))].map((n) => n.toString(36)).join("-");
}
