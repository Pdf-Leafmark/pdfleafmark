import { expect, it } from "vitest";
import { ownBuffer } from "./own-buffer";

it("reuses a buffer that fits exactly and copies out part of a larger one", () => {
  const exact = new Uint8Array([1, 2, 3]);
  expect(ownBuffer(exact)).toBe(exact.buffer);
  const part = new Uint8Array([1, 2, 3, 4]).subarray(1, 3);
  expect([...new Uint8Array(ownBuffer(part))]).toEqual([2, 3]);
});
