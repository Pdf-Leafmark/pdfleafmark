import { describe, expect, it } from "vitest";
import { isSplitRequest, isSplitResponse } from "./split-messages";

const buffer = () => new ArrayBuffer(8);

describe("isSplitRequest", () => {
  it("accepts valid requests, with and without ZIP names", () => {
    expect(isSplitRequest({ type: "split", file: buffer(), groups: [[0, 1], [2]], zipNames: null })).toBe(true);
    expect(isSplitRequest({ type: "split", file: buffer(), groups: [[0], [1]], zipNames: ["a.pdf", "b.pdf"] })).toBe(
      true,
    );
  });

  it.each([
    ["null", null],
    ["a string", "split"],
    ["the wrong type", { type: "merge", file: buffer(), groups: [[0]], zipNames: null }],
    ["a file that is not an ArrayBuffer", { type: "split", file: new Uint8Array(4), groups: [[0]], zipNames: null }],
    ["groups that are not arrays", { type: "split", file: buffer(), groups: [0], zipNames: null }],
    ["negative page indices", { type: "split", file: buffer(), groups: [[-1]], zipNames: null }],
    ["fractional page indices", { type: "split", file: buffer(), groups: [[0.5]], zipNames: null }],
    ["string page indices", { type: "split", file: buffer(), groups: [["0"]], zipNames: null }],
    ["missing ZIP names", { type: "split", file: buffer(), groups: [[0]] }],
    ["too few ZIP names", { type: "split", file: buffer(), groups: [[0], [1]], zipNames: ["a.pdf"] }],
    ["empty ZIP names", { type: "split", file: buffer(), groups: [[0]], zipNames: [""] }],
    ["non-string ZIP names", { type: "split", file: buffer(), groups: [[0]], zipNames: [1] }],
  ])("rejects %s", (_, data) => {
    expect(isSplitRequest(data)).toBe(false);
  });
});

describe("isSplitResponse", () => {
  it("accepts progress, done and error messages", () => {
    expect(isSplitResponse({ type: "progress", done: 1, total: 3 })).toBe(true);
    expect(isSplitResponse({ type: "done", parts: [buffer()], zip: null, sourcePageCount: 3 })).toBe(true);
    expect(isSplitResponse({ type: "done", parts: [buffer(), buffer()], zip: buffer(), sourcePageCount: 3 })).toBe(true);
    expect(isSplitResponse({ type: "error", reason: "encrypted" })).toBe(true);
    expect(isSplitResponse({ type: "error", reason: "memory" })).toBe(true);
  });

  it.each([
    ["null", null],
    ["an unknown type", { type: "other" }],
    ["progress past the total", { type: "progress", done: 4, total: 3 }],
    ["progress with a zero total", { type: "progress", done: 0, total: 0 }],
    ["parts that are not buffers", { type: "done", parts: ["x"], zip: null, sourcePageCount: 1 }],
    ["a zip that is not a buffer", { type: "done", parts: [], zip: "x", sourcePageCount: 1 }],
    ["a missing page count", { type: "done", parts: [], zip: null }],
    ["an unknown failure", { type: "error", reason: "a.pdf is broken" }],
  ])("rejects %s", (_, data) => {
    expect(isSplitResponse(data)).toBe(false);
  });
});
