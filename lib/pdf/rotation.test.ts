import { describe, expect, it } from "vitest";
import { isRotation, normaliseRotation } from "./rotation";

describe("isRotation", () => {
  it("accepts only right angles from 0 to 270", () => {
    expect([0, 90, 180, 270].every(isRotation)).toBe(true);
    expect([45, 360, -90, "90", null, undefined].some(isRotation)).toBe(false);
  });
});

describe("normaliseRotation", () => {
  it.each([
    [0, 0],
    [360, 0],
    [450, 90],
    [-90, 270],
    [-360, 0],
    [89, 90],
  ])("turns %i into %i", (angle, expected) => {
    // Object.is also rules out -0, which would be written to the PDF as "-0".
    expect(Object.is(normaliseRotation(angle), expected)).toBe(true);
  });
});
