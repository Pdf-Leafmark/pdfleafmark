import { describe, expect, it } from "vitest";
import { isRotateRequest, isRotateResponse } from "./rotate-messages";

const file = new ArrayBuffer(8);

describe("isRotateRequest", () => {
  it("accepts a file with right-angle rotations", () => {
    expect(isRotateRequest({ type: "rotate", file, rotations: [0, 90, 180, 270] })).toBe(true);
  });

  it.each([
    null,
    { type: "organize", file, rotations: [] },
    { type: "rotate", file: new Uint8Array(4), rotations: [] },
    { type: "rotate", file, rotations: "90" },
    { type: "rotate", file, rotations: [45] },
    { type: "rotate", file, rotations: [90, "90"] },
  ])("rejects bad request %#", (data) => {
    expect(isRotateRequest(data)).toBe(false);
  });
});

describe("isRotateResponse", () => {
  it.each([
    { type: "progress", done: 1, total: 2 },
    { type: "done", file, pageCount: 3 },
    { type: "error", reason: "encrypted" },
    { type: "error", reason: "memory" },
  ])("accepts $type", (data) => {
    expect(isRotateResponse(data)).toBe(true);
  });

  it.each([
    undefined,
    { type: "progress", done: 3, total: 2 },
    { type: "progress", done: 0, total: 0 },
    { type: "done", pageCount: 3 },
    { type: "done", file, pageCount: -1 },
    { type: "error", reason: "secret.pdf is broken" },
    { type: "hello" },
  ])("rejects bad response %#", (data) => {
    expect(isRotateResponse(data)).toBe(false);
  });
});
