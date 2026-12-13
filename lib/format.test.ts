import { describe, expect, it } from "vitest";
import { formatFileSize } from "./format";

describe("formatFileSize", () => {
  it.each([
    [0, "0 B"],
    [1, "1 B"],
    [1023, "1023 B"],
    [1024, "1 KB"],
    [1536, "1.5 KB"],
    [10 * 1024 + 300, "10 KB"],
    [5 * 1024 * 1024, "5 MB"],
    [2.25 * 1024 ** 3, "2.3 GB"],
    [3000 * 1024 ** 3, "3000 GB"],
  ])("formats %d bytes as %s", (bytes, expected) => {
    expect(formatFileSize(bytes)).toBe(expected);
  });

  it.each([-1, Number.NaN, Number.POSITIVE_INFINITY])("rejects %d", (bytes) => {
    expect(() => formatFileSize(bytes)).toThrow(RangeError);
  });
});
