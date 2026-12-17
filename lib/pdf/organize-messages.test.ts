import { describe, expect, it } from "vitest";
import { isOrganizeRequest, isOrganizeResponse } from "./organize-messages";

const buffer = () => new ArrayBuffer(8);
const request = (pages: unknown) => ({ type: "organize", file: buffer(), pages });

describe("isOrganizeRequest", () => {
  it("accepts pages and blank pages with any right-angle rotation", () => {
    expect(
      isOrganizeRequest(
        request([
          { kind: "page", source: 0, rotate: 0 },
          { kind: "page", source: 0, rotate: 270 },
          { kind: "blank", sizeOf: 1, rotate: 90 },
        ]),
      ),
    ).toBe(true);
    expect(isOrganizeRequest(request([]))).toBe(true); // the worker itself reports "empty"
  });

  it.each([
    ["null", null],
    ["the wrong type", { type: "split", file: buffer(), pages: [] }],
    ["a file that is not an ArrayBuffer", { type: "organize", file: new Uint8Array(4), pages: [] }],
    ["pages that are not an array", request({})],
    ["an unknown kind", request([{ kind: "image", source: 0, rotate: 0 }])],
    ["a negative page", request([{ kind: "page", source: -1, rotate: 0 }])],
    ["a string page", request([{ kind: "page", source: "0", rotate: 0 }])],
    ["a missing rotation", request([{ kind: "page", source: 0 }])],
    ["an odd rotation", request([{ kind: "page", source: 0, rotate: 45 }])],
    ["a blank without a size", request([{ kind: "blank", rotate: 0 }])],
  ])("rejects %s", (_, data) => {
    expect(isOrganizeRequest(data)).toBe(false);
  });
});

describe("isOrganizeResponse", () => {
  it("accepts progress, done and error messages", () => {
    expect(isOrganizeResponse({ type: "progress", done: 1, total: 3 })).toBe(true);
    expect(isOrganizeResponse({ type: "done", file: buffer(), pageCount: 3, sourcePageCount: 2 })).toBe(true);
    expect(isOrganizeResponse({ type: "error", reason: "encrypted" })).toBe(true);
    expect(isOrganizeResponse({ type: "error", reason: "memory" })).toBe(true);
  });

  it.each([
    ["null", null],
    ["progress past the total", { type: "progress", done: 4, total: 3 }],
    ["progress with a zero total", { type: "progress", done: 0, total: 0 }],
    ["done without a file", { type: "done", pageCount: 3, sourcePageCount: 2 }],
    ["done with a bad count", { type: "done", file: buffer(), pageCount: -1, sourcePageCount: 2 }],
    ["an unknown error", { type: "error", reason: "secret.pdf is broken" }],
    ["an unknown type", { type: "hello" }],
  ])("rejects %s", (_, data) => {
    expect(isOrganizeResponse(data)).toBe(false);
  });
});
