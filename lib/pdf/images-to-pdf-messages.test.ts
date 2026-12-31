import { describe, expect, it } from "vitest";
import { isImagesToPdfRequest, isImagesToPdfResponse } from "./images-to-pdf-messages";

const image = { file: new ArrayBuffer(1), width: 4, height: 3, rotation: 0, crop: null };
const request = {
  type: "images-to-pdf",
  images: [image],
  layout: { size: "a4", orientation: "auto", margin: "none", perPage: 1 },
  small: false,
  names: null,
  maxPixels: 100,
};

describe("isImagesToPdfRequest", () => {
  it("accepts well-formed requests", () => {
    expect(isImagesToPdfRequest(request)).toBe(true);
    expect(isImagesToPdfRequest({ ...request, names: ["a.pdf"] })).toBe(true);
  });

  it.each([
    null,
    { ...request, type: "merge" },
    { ...request, images: "x" },
    { ...request, images: [{ ...image, file: "x" }] },
    { ...request, images: [{ ...image, width: 0 }] },
    { ...request, layout: {} },
    { ...request, small: 1 },
    { ...request, names: [1] },
    { ...request, names: undefined },
    { ...request, maxPixels: 0 },
  ])("rejects %j", (data) => expect(isImagesToPdfRequest(data)).toBe(false));
});

describe("isImagesToPdfResponse", () => {
  it.each([
    { type: "progress", done: 1, total: 2 },
    { type: "done", pieces: [new ArrayBuffer(1)], pageCount: 1 },
    { type: "error", reason: "invalid", imageIndex: 0 },
    { type: "error", reason: "memory" },
  ])("accepts $type", (data) => expect(isImagesToPdfResponse(data)).toBe(true));

  it.each([
    undefined,
    { type: "progress", done: 3, total: 2 },
    { type: "done", pieces: ["x"], pageCount: 1 },
    { type: "done", pieces: new ArrayBuffer(1), pageCount: 1 },
    { type: "error", reason: "<img src=x>" },
    { type: "error", reason: "invalid", imageIndex: "0" },
    { type: "other" },
  ])("rejects %j", (data) => expect(isImagesToPdfResponse(data)).toBe(false));
});
