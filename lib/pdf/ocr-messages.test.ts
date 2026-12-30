import { describe, expect, it } from "vitest";
import { isOcrRequest, isOcrResponse } from "./ocr-messages";

const file = new ArrayBuffer(8);
const word = { text: "gate", left: 1, right: 9, bottom: 10 };
const line = { height: 10, words: [word] };
const page = { index: 0, width: 100, height: 200, angle: 0.01, lines: [line] };

describe("isOcrRequest", () => {
  it("accepts a file with pages of words", () => {
    expect(isOcrRequest({ type: "ocr", file, pages: [page, { ...page, index: 1, lines: [] }] })).toBe(true);
  });

  it.each([
    null,
    { type: "rotate", file, pages: [] },
    { type: "ocr", file: new Uint8Array(4), pages: [] },
    { type: "ocr", file, pages: "all" },
    { type: "ocr", file, pages: [{ ...page, index: -1 }] },
    { type: "ocr", file, pages: [{ ...page, width: 0 }] },
    { type: "ocr", file, pages: [{ ...page, angle: Number.NaN }] },
    { type: "ocr", file, pages: [{ ...page, lines: [{ ...line, height: "10" }] }] },
    { type: "ocr", file, pages: [{ ...page, lines: [{ ...line, words: [{ ...word, text: "" }] }] }] },
    { type: "ocr", file, pages: [{ ...page, lines: [{ ...line, words: [{ ...word, left: Infinity }] }] }] },
  ])("rejects bad request %#", (data) => {
    expect(isOcrRequest(data)).toBe(false);
  });
});

describe("isOcrResponse", () => {
  it.each([
    { type: "progress", done: 1, total: 2 },
    { type: "done", file, pageCount: 3 },
    { type: "error", reason: "encrypted" },
  ])("accepts $type", (data) => {
    expect(isOcrResponse(data)).toBe(true);
  });

  it.each([
    undefined,
    { type: "progress", done: 3, total: 2 },
    { type: "done", pageCount: 3 },
    { type: "error", reason: "secret.pdf is broken" },
    { type: "hello" },
  ])("rejects bad response %#", (data) => {
    expect(isOcrResponse(data)).toBe(false);
  });
});
