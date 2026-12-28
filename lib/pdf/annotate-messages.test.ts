import { describe, expect, it } from "vitest";
import { isAnnotateRequest, isAnnotateResponse } from "./annotate-messages";

const file = new ArrayBuffer(8);
const rect = { x: 0, y: 0, width: 10, height: 10 };
const stroke = { color: "#ff0000", thickness: 2 };
const point = { x: 1, y: 2 };
const request = (annotation: unknown, changes: object = {}) => ({
  type: "annotate",
  file,
  pictures: [new ArrayBuffer(4)],
  pages: [{ index: 0, width: 600, annotations: [annotation] }],
  ...changes,
});
const good = { kind: "rectangle", ...rect, ...stroke };

describe("isAnnotateRequest", () => {
  it.each([
    good,
    { kind: "highlight", rects: [rect], color: "#fde047" },
    { kind: "pen", points: [point], ...stroke },
    { kind: "arrow", from: point, to: rect, ...stroke },
    { kind: "note", ...point, card: point, text: "", opacity: 0.2 },
    { kind: "text", ...rect, text: "Hi", color: "#000000", size: 12, picture: 0 },
    { kind: "signature", ...rect, picture: 0, opacity: 1 },
  ])("accepts a valid $kind", (annotation) => {
    expect(isAnnotateRequest(request(annotation))).toBe(true);
  });

  it.each([
    null,
    "highlight",
    { ...good, kind: "script" },
    { ...good, color: "red" },
    { ...good, thickness: 0 },
    { ...good, width: -1 },
    { ...good, x: Number.NaN },
    { ...good, y: 1e9 },
    { kind: "highlight", rects: [], color: "#fde047" },
    { kind: "pen", points: Array.from({ length: 5001 }, () => point), ...stroke },
    { kind: "line", from: point, ...stroke },
    { kind: "note", ...point, card: point, text: "x".repeat(2001), opacity: 1 },
    { kind: "note", ...point, card: point, text: "", opacity: 0 },
    { kind: "image", ...rect, picture: 1, opacity: 1 },
  ])("rejects bad annotation %#", (annotation) => {
    expect(isAnnotateRequest(request(annotation))).toBe(false);
  });

  it.each([
    { type: "watermark" },
    { file: "a.pdf" },
    { pictures: ["data:image/png"] },
    { pages: [] },
    { pages: "all" },
    { pages: [{ index: -1, width: 600, annotations: [good] }] },
    { pages: [{ index: 0, width: 0, annotations: [good] }] },
  ])("rejects bad request %#", (changes) => {
    expect(isAnnotateRequest(request(good, changes))).toBe(false);
  });
});

describe("isAnnotateResponse", () => {
  it.each([
    { type: "progress", done: 1, total: 2 },
    { type: "done", file, pageCount: 3 },
    { type: "error", reason: "image" },
  ])("accepts $type", (data) => {
    expect(isAnnotateResponse(data)).toBe(true);
  });

  it.each([
    undefined,
    { type: "progress", done: 3, total: 2 },
    { type: "done", pageCount: 3 },
    { type: "error", reason: "secret.pdf is broken" },
  ])("rejects bad response %#", (data) => {
    expect(isAnnotateResponse(data)).toBe(false);
  });
});
