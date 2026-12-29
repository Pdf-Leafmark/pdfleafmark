// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Turns annotations and form fields into normal page content. Pure TypeScript on top of pdf-lib.
 *
 * pdf-lib has its own version, but that one fails on fields without an appearance, shows hidden
 * fields, and misplaces appearances that are scaled or turned.
 */
import {
  PDFArray,
  PDFDict,
  PDFName,
  PDFRef,
  PDFStream,
  concatTransformationMatrix,
  drawObject,
  popGraphicsState,
  pushGraphicsState,
  type PDFDocument,
  type PDFPage,
} from "pdf-lib";
import { acroFormOf, annotationsOf, isShown, isWidget, key, numberOf, rectOf } from "./form-fields";

type Matrix = [number, number, number, number, number, number];

/** Draws every field, and the given annotations, on their pages. Then removes them and the form. */
export function flattenForm(doc: PDFDocument, others: readonly PDFRef[] = []): void {
  const extra = new Set(others.map((ref) => doc.context.lookup(ref)));
  const resources = acroFormOf(doc)?.get(key("DR"));
  for (const page of doc.getPages()) {
    const annotations = annotationsOf(page);
    const chosen = annotations.filter(({ dict }) => isWidget(dict) || extra.has(dict));
    if (chosen.length === 0) continue;
    for (const { dict } of chosen) {
      if (isShown(dict)) drawAppearance(doc, page, dict, resources instanceof PDFRef || resources instanceof PDFDict ? resources : null);
    }
    const kept = annotations.filter((annotation) => !chosen.includes(annotation)).map(({ entry }) => entry);
    page.node.set(key("Annots"), doc.context.obj(kept));
  }
  doc.catalog.delete(key("AcroForm"));
}

/** The picture of an annotation in its current state, if it has one. */
function currentAppearance(annotation: PDFDict): { ref: PDFRef; stream: PDFStream } | null {
  const looks = annotation.lookup(key("AP"));
  if (!(looks instanceof PDFDict)) return null;
  const { context } = annotation;
  let entry = looks.get(key("N"));
  const states = context.lookup(entry);
  if (states instanceof PDFDict) {
    const state = annotation.lookup(key("AS"));
    entry = state instanceof PDFName ? states.get(state) : undefined;
  }
  const stream = context.lookup(entry);
  return entry instanceof PDFRef && stream instanceof PDFStream ? { ref: entry, stream } : null;
}

function drawAppearance(doc: PDFDocument, page: PDFPage, annotation: PDFDict, resources: PDFRef | PDFDict | null) {
  const look = currentAppearance(annotation);
  const rect = rectOf(annotation);
  const box = look && rectOf(look.stream.dict, "BBox");
  if (!look || !rect || !box) return;
  const { dict } = look.stream;
  const [a, b, c, d, e, f] = matrixOf(dict);

  // Where the picture's own matrix puts its box (PDF 32000-1, 12.5.5).
  const corners = [[box[0], box[1]], [box[2], box[1]], [box[0], box[3]], [box[2], box[3]]];
  const xs = corners.map(([x, y]) => a * x + c * y + e);
  const ys = corners.map(([x, y]) => b * x + d * y + f);
  const [left, bottom] = [Math.min(...xs), Math.min(...ys)];
  const [width, height] = [Math.max(...xs) - left, Math.max(...ys) - bottom];
  if (!(width > 0) || !(height > 0)) return;
  const across = (rect[2] - rect[0]) / width;
  const up = (rect[3] - rect[1]) / height;

  // Pictures of annotations may leave these out, but page content needs them.
  dict.set(key("Type"), key("XObject"));
  dict.set(key("Subtype"), key("Form"));
  if (resources && !dict.has(key("Resources"))) dict.set(key("Resources"), resources);

  page.pushOperators(
    pushGraphicsState(),
    concatTransformationMatrix(across, 0, 0, up, rect[0] - left * across, rect[1] - bottom * up),
    drawObject(page.node.newXObject("Field", look.ref)),
    popGraphicsState(),
  );
}

function matrixOf(dict: PDFDict): Matrix {
  const list = dict.lookup(key("Matrix"));
  const numbers = list instanceof PDFArray ? list.asArray().map((_, i) => numberOf(list.lookup(i))) : [];
  return numbers.length === 6 && numbers.every((n) => n !== null) ? (numbers as Matrix) : [1, 0, 0, 1, 0, 0];
}
