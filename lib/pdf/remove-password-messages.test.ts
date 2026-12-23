import { describe, expect, it } from "vitest";
import { isRemovePasswordRequest, isRemovePasswordResponse } from "./remove-password-messages";

const file = new ArrayBuffer(8);

describe("isRemovePasswordRequest", () => {
  it("accepts a file with a password, which may be empty", () => {
    expect(isRemovePasswordRequest({ type: "remove-password", file, password: "leaf" })).toBe(true);
    expect(isRemovePasswordRequest({ type: "remove-password", file, password: "" })).toBe(true);
  });

  it.each([
    null,
    { type: "rotate", file, password: "leaf" },
    { type: "remove-password", file: new Uint8Array(4), password: "leaf" },
    { type: "remove-password", file },
    { type: "remove-password", file, password: 1234 },
  ])("rejects bad request %#", (data) => {
    expect(isRemovePasswordRequest(data)).toBe(false);
  });
});

describe("isRemovePasswordResponse", () => {
  it.each([
    { type: "progress", done: 10, total: 100 },
    { type: "done", file, pageCount: 3 },
    { type: "error", reason: "wrong-password" },
    { type: "error", reason: "load" },
  ])("accepts valid response %#", (data) => {
    expect(isRemovePasswordResponse(data)).toBe(true);
  });

  it.each([
    undefined,
    { type: "progress", done: 101, total: 100 },
    { type: "done", file: "bytes", pageCount: 3 },
    { type: "done", file, pageCount: 1.5 },
    { type: "error", reason: "statement.pdf: invalid password" },
    { type: "hello" },
  ])("rejects bad response %#", (data) => {
    expect(isRemovePasswordResponse(data)).toBe(false);
  });
});
