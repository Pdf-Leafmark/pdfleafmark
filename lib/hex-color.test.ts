import { describe, expect, it } from "vitest";
import { parseHexColor } from "./hex-color";

describe("parseHexColor", () => {
  it.each([
    ["#1d4ed8", "#1d4ed8"],
    [" 1D4ED8 ", "#1d4ed8"],
    ["#fff", "#ffffff"],
    ["a1B", "#aa11bb"],
  ])("reads %s", (text, color) => {
    expect(parseHexColor(text)).toBe(color);
  });

  it.each(["", "#", "#12", "#1234", "#12345g", "red", "#1234567", "##ffffff"])("refuses %s", (text) => {
    expect(parseHexColor(text)).toBeNull();
  });
});
