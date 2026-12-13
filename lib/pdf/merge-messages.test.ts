import { describe, expect, it } from "vitest";
import { isMergeRequest, isMergeResponse } from "./merge-messages";

describe("isMergeRequest", () => {
  it("accepts a list of ArrayBuffers", () => {
    expect(isMergeRequest({ type: "merge", files: [new ArrayBuffer(1), new ArrayBuffer(2)] })).toBe(true);
  });

  it("rejects anything else", () => {
    for (const data of [
      null,
      "merge",
      { type: "merge" },
      { type: "merge", files: "x" },
      { type: "merge", files: [new Uint8Array(1)] },
      { type: "merge", files: [{ name: "a.pdf" }] },
      { type: "split", files: [] },
    ]) {
      expect(isMergeRequest(data)).toBe(false);
    }
  });
});

describe("isMergeResponse", () => {
  it("accepts well-formed messages", () => {
    expect(isMergeResponse({ type: "progress", done: 1, total: 3 })).toBe(true);
    expect(isMergeResponse({ type: "done", pdf: new ArrayBuffer(4), pageCount: 2 })).toBe(true);
    expect(isMergeResponse({ type: "error", reason: "encrypted", fileIndex: 0 })).toBe(true);
    expect(isMergeResponse({ type: "error", reason: "memory" })).toBe(true);
  });

  it("rejects malformed messages", () => {
    for (const data of [
      undefined,
      { type: "progress", done: 4, total: 3 },
      { type: "progress", done: -1, total: 3 },
      { type: "progress", done: 0, total: 0 },
      { type: "progress", done: 0.5, total: 1 },
      { type: "done", pdf: "data", pageCount: 1 },
      { type: "done", pdf: new ArrayBuffer(1) },
      { type: "error", reason: "<img src=x>" },
      { type: "error", reason: "invalid", fileIndex: "1" },
      { type: "other" },
    ]) {
      expect(isMergeResponse(data)).toBe(false);
    }
  });
});
