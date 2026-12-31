import { describe, expect, it } from "vitest";
import { isPageNumbersRequest, isPageNumbersResponse } from "./page-numbers-messages";

const file = new ArrayBuffer(8);
const good = {
  type: "page-numbers",
  file,
  placement: { edge: "top", side: "right", mirror: true, size: 11, margin: 34 },
  groups: [{ font: "Times", color: "#111111", background: true, labels: [{ page: 0, text: "i" }] }],
};

describe("isPageNumbersRequest", () => {
  it("accepts complete settings", () => {
    expect(isPageNumbersRequest(good)).toBe(true);
  });

  it.each([
    null,
    { ...good, type: "watermark" },
    { ...good, file: new Uint8Array(4) },
    { ...good, placement: {} },
    { ...good, groups: [{ labels: [] }] },
  ])("rejects bad request %#", (data) => {
    expect(isPageNumbersRequest(data)).toBe(false);
  });
});

describe("isPageNumbersResponse", () => {
  it.each([
    { type: "progress", done: 1, total: 2 },
    { type: "done", file, pageCount: 3 },
    { type: "error", reason: "range" },
  ])("accepts $type", (data) => {
    expect(isPageNumbersResponse(data)).toBe(true);
  });

  it.each([
    undefined,
    { type: "progress", done: 3, total: 2 },
    { type: "done", pageCount: 3 },
    { type: "error", reason: "secret.pdf is broken" },
    { type: "hello" },
  ])("rejects bad response %#", (data) => {
    expect(isPageNumbersResponse(data)).toBe(false);
  });
});
