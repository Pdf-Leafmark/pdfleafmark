import { describe, expect, it } from "vitest";
import { isCompressRequest, isCompressResponse, isZipRequest } from "./compress-messages";

const file = new ArrayBuffer(4);
const options = { images: { dpi: 150, quality: 70 }, targetBytes: null, grayscale: false, removeMetadata: false };

describe("isCompressRequest", () => {
  it("accepts every kind of options", () => {
    expect(isCompressRequest({ type: "compress", file, options })).toBe(true);
    expect(isCompressRequest({ type: "compress", file, options: { ...options, images: { dpi: null, quality: 90 } } })).toBe(true);
    expect(isCompressRequest({ type: "compress", file, options: { ...options, images: null, targetBytes: 5 } })).toBe(true);
  });

  it.each([
    ["nothing", null],
    ["another type", { type: "merge", file, options }],
    ["no file", { type: "compress", options }],
    ["no options", { type: "compress", file }],
    ["an impossible quality", { type: "compress", file, options: { ...options, images: { dpi: 150, quality: 101 } } }],
    ["an impossible resolution", { type: "compress", file, options: { ...options, images: { dpi: 0, quality: 50 } } }],
    ["a negative limit", { type: "compress", file, options: { ...options, targetBytes: -1 } }],
    ["a missing choice", { type: "compress", file, options: { ...options, grayscale: undefined } }],
  ])("refuses %s", (_, data) => {
    expect(isCompressRequest(data)).toBe(false);
  });
});

describe("isZipRequest", () => {
  it("checks every entry", () => {
    expect(isZipRequest({ type: "zip", files: [{ name: "a.pdf", file }] })).toBe(true);
    expect(isZipRequest({ type: "zip", files: [{ name: "a.pdf", file }, { name: 1, file }] })).toBe(false);
    expect(isZipRequest({ type: "zip", files: "a.pdf" })).toBe(false);
    expect(isZipRequest(undefined)).toBe(false);
  });
});

describe("isCompressResponse", () => {
  it.each([
    { type: "progress", done: 1, total: 100 },
    { type: "done", file, pageCount: 2 },
    { type: "done", file: null, pageCount: 2 },
    { type: "zipped", file },
    { type: "error", reason: "load" },
  ])("accepts $type", (data) => {
    expect(isCompressResponse(data)).toBe(true);
  });

  it.each([
    "done",
    { type: "progress", done: 5, total: 1 },
    { type: "done", file, pageCount: -1 },
    { type: "done", pageCount: 1 },
    { type: "zipped", file: null },
    { type: "error", reason: "secret.pdf is damaged" },
    { type: "other" },
  ])("refuses %j", (data) => {
    expect(isCompressResponse(data)).toBe(false);
  });
});
