// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Draws the text of a form field as a picture, in the browser only. Used for text that the PDF's
 * built-in font cannot write, such as Bangla or Chinese: the visitor's own fonts can. The layout
 * follows lib/pdf/fill-form.ts, which draws all other text.
 */
import {
  LINE_SPACING,
  firstShownOption,
  fittingSize,
  shownText,
  textSize,
  type Answer,
  type DropdownField,
  type ListField,
  type TextField,
  type Widget,
} from "@/lib/form/fields";
import type { Size } from "@/lib/pdf/page-geometry";
import { context2d, makeCanvas, toPicture } from "./watermark-image";

/** Pixels for each point: sharp when printed. */
const SHARPNESS = 4;
/** Phones cannot draw larger pictures. */
const MAX_PIXELS = 4_000_000;
/** Space between a field's sides and its text, in points. */
const SIDE = 2;
const CHOSEN = "#99c1da";
const FONT = "Helvetica, Arial, sans-serif";
const RIGHT_TO_LEFT = /^\P{L}*[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}]/u;

export type WrittenField = TextField | DropdownField | ListField;

/** A see-through picture of an answer, exactly as large as its place on the page. */
export async function drawAnswer(field: WrittenField, answer: Answer, { rect, turned }: Widget): Promise<Blob> {
  const size = turned === 90 || turned === 270 ? { width: rect.height, height: rect.width } : { width: rect.width, height: rect.height };
  const scale = Math.min(SHARPNESS, Math.sqrt(MAX_PIXELS / (size.width * size.height)));
  const canvas = makeCanvas(size.width * scale, size.height * scale);
  const context = context2d(canvas);
  context.scale(canvas.width / size.width, canvas.height / size.height);
  if (field.type === "list") drawList(context, field, [answer].flat(), size);
  else drawText(context, field, String(answer), size);
  return (await toPicture(canvas)).blob;
}

function write(context: CanvasRenderingContext2D, text: string, x: number, y: number) {
  context.direction = RIGHT_TO_LEFT.test(text) ? "rtl" : "ltr";
  context.fillText(text, x, y);
}

function drawText(context: CanvasRenderingContext2D, field: TextField | DropdownField, answer: string, { width, height }: Size) {
  const text = shownText(field, answer);
  const multiline = field.type === "text" && field.multiline;
  const comb = field.type === "text" && field.comb && field.maxLength;
  const inside = width - 2 * SIDE;
  const size = fittingSize(textSize({ fontSize: field.fontSize, multiline }, { x: 0, y: 0, width, height }), (smaller) => {
    context.font = `${smaller}px ${FONT}`;
    if (multiline) return wrap(context, text, inside).length * smaller * LINE_SPACING <= height - 2 * SIDE;
    return Boolean(comb) || context.measureText(text).width <= inside;
  });
  context.font = `${size}px ${FONT}`;
  context.fillStyle = field.color;
  context.textAlign = field.type === "text" ? field.align : "left";
  const x = { left: SIDE, center: width / 2, right: width - SIDE }[field.type === "text" ? field.align : "left"];
  // The baseline that puts capitals in the middle.
  const middle = height / 2 + size * 0.36;

  if (comb) {
    const box = width / comb;
    context.textAlign = "center";
    [...text].forEach((letter, i) => write(context, letter, (i + 0.5) * box, middle));
  } else if (multiline) {
    wrap(context, text, inside).forEach((line, i) => write(context, line, x, SIDE + size + i * size * LINE_SPACING));
  } else {
    write(context, text.replace(/\s/g, " "), x, middle);
  }
}

function drawList(context: CanvasRenderingContext2D, field: ListField, chosen: readonly string[], { width, height }: Size) {
  const size = textSize({ fontSize: field.fontSize, multiline: true }, { x: 0, y: 0, width, height });
  const line = size * LINE_SPACING;
  context.font = `${size}px ${FONT}`;
  field.options.slice(firstShownOption(field, chosen, size, height)).forEach(({ value, label }, i) => {
    if (i * line > height) return;
    if (chosen.includes(value)) {
      context.fillStyle = CHOSEN;
      context.fillRect(0, i * line, width, line);
    }
    context.fillStyle = field.color;
    write(context, label.replace(/\s/g, " "), SIDE, i * line + size);
  });
}

/** Breaks lines that are too long, between words if possible. Some scripts have no spaces, so also inside words. */
function wrap(context: CanvasRenderingContext2D, text: string, width: number): string[] {
  const fits = (line: string) => context.measureText(line.trimEnd()).width <= width;
  const letters = new Intl.Segmenter(undefined, { granularity: "grapheme" });
  return text.split("\n").flatMap((paragraph) => {
    const lines = [""];
    const add = (part: string) => {
      if (lines[lines.length - 1] !== "" && !fits(lines[lines.length - 1] + part)) lines.push("");
      lines[lines.length - 1] += part;
    };
    for (const word of paragraph.match(/\s*\S+\s*|\s+/g) ?? []) {
      if (fits(word)) add(word);
      else for (const { segment } of letters.segment(word)) add(segment);
    }
    return lines.map((line) => line.trimEnd());
  });
}
