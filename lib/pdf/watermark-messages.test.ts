import { describe, expect, it } from "vitest";
import { isWatermarkRequest, isWatermarkResponse } from "./watermark-messages";

const file = new ArrayBuffer(8);
const png = new ArrayBuffer(4);
const good = {
  type: "watermark",
  file,
  png,
  placement: { scale: 0.5, angle: 0, position: { kind: "preset", cell: 4 } },
  opacity: 0.3,
  pages: [0, 2],
};

describe("isWatermarkRequest", () => {
  it("accepts complete settings", () => {
    expect(isWatermarkRequest(good)).toBe(true);
  });

  it.each([
    null,
    { ...good, type: "rotate" },
    { ...good, file: new Uint8Array(4) },
    { ...good, png: "data:image/png" },
    { ...good, placement: { scale: 5 } },
    { ...good, opacity: 0 },
    { ...good, pages: "all" },
    { ...good, pages: [-1] },
  ])("rejects bad request %#", (data) => {
    expect(isWatermarkRequest(data)).toBe(false);
  });
});

describe("isWatermarkResponse", () => {
  it.each([
    { type: "progress", done: 1, total: 2 },
    { type: "done", file, pageCount: 3 },
    { type: "error", reason: "image" },
  ])("accepts $type", (data) => {
    expect(isWatermarkResponse(data)).toBe(true);
  });

  it.each([
    undefined,
    { type: "progress", done: 3, total: 2 },
    { type: "done", pageCount: 3 },
    { type: "error", reason: "secret.pdf is broken" },
    { type: "hello" },
  ])("rejects bad response %#", (data) => {
    expect(isWatermarkResponse(data)).toBe(false);
  });
});
