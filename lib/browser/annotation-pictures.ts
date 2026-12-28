// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Measures and draws the parts of annotations that are saved as pictures, in the browser only:
 * text (so that every language and font works) and drawn signatures.
 */
import { LINE_HEIGHT, boundsOfPoints, type TextItem } from "@/lib/annotate/items";
import { penCurves, type Rect } from "@/lib/pdf/annotations";
import type { Point } from "@/lib/pdf/page-geometry";
import { context2d, makeCanvas, toPicture, type MarkPicture } from "./watermark-image";

export interface FontFace {
  /** CSS font-family value. */
  family: string;
  weight: number;
}

const css = ({ family, weight }: FontFace, size: number) => `${weight} ${size}px ${family}, sans-serif`;

/** The size of a text and where its baseline is. Load the font first, or measure again after it. */
export function measureTextItem(text: string, size: number, face: FontFace): Pick<TextItem, "width" | "height" | "baseline"> {
  const context = context2d(document.createElement("canvas"));
  const measureAt = 100;
  context.font = css(face, measureAt);
  const lines = text.split("\n");
  const width = Math.max(...lines.map((line) => context.measureText(line).width));
  const { fontBoundingBoxAscent: up, fontBoundingBoxDescent: down } = context.measureText("x");
  return {
    // Never empty, so it can be selected and saved.
    width: Math.max((width / measureAt) * size, size / 4),
    height: lines.length * size * LINE_HEIGHT,
    // Where a browser puts the baseline in a line of this height, so typing looks the same.
    baseline: (LINE_HEIGHT - (up + down) / measureAt) / 2 + up / measureAt,
  };
}

/** About 300 dpi. */
const PIXELS_PER_POINT = 4;
const MAX_SIDE = 4000;

/** Draws a text. The rectangle is larger than the text, because letters can stick out of their line. */
export async function drawTextItem(item: TextItem, face: FontFace): Promise<{ blob: Blob; rect: Rect }> {
  const pad = item.size / 2;
  const rect = { x: item.x - pad, y: item.y - pad, width: item.width + 2 * pad, height: item.height + 2 * pad };
  const scale = Math.min(PIXELS_PER_POINT, MAX_SIDE / Math.max(rect.width, rect.height));
  const canvas = makeCanvas(rect.width * scale, rect.height * scale);
  const context = context2d(canvas);
  context.scale(canvas.width / rect.width, canvas.height / rect.height);
  context.font = css(face, item.size);
  context.textAlign = "left";
  context.fillStyle = item.color;
  item.text.split("\n").forEach((line, i) => {
    context.fillText(line, pad, pad + item.size * (item.baseline + i * LINE_HEIGHT));
  });
  const { blob } = await toPicture(canvas);
  return { blob, rect };
}

const INK_SCALE = 3;

/** Draws pen strokes, cropped to what was drawn. */
export function drawStrokes(strokes: readonly (readonly Point[])[], color: string, thickness: number): Promise<MarkPicture> {
  const { x, y, width, height } = boundsOfPoints(strokes.flat());
  const canvas = makeCanvas((width + 2 * thickness) * INK_SCALE, (height + 2 * thickness) * INK_SCALE);
  const context = context2d(canvas);
  context.scale(INK_SCALE, INK_SCALE);
  context.translate(thickness - x, thickness - y);
  context.strokeStyle = color;
  context.lineWidth = thickness;
  context.lineCap = "round";
  context.lineJoin = "round";
  for (const points of strokes) {
    context.beginPath();
    context.moveTo(points[0].x, points[0].y);
    for (const { c1, c2, to } of penCurves(points)) context.bezierCurveTo(c1.x, c1.y, c2.x, c2.y, to.x, to.y);
    context.stroke();
  }
  return toPicture(canvas);
}
