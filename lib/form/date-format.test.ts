import { describe, expect, it } from "vitest";
import { formatDate } from "./date-format";

const date = new Date(2027, 2, 5); // Friday 5 March 2027

describe("formatDate", () => {
  it.each([
    ["dd/mm/yyyy", "05/03/2027"],
    ["m/d/yy", "3/5/27"],
    ["yyyy-mm-dd", "2027-03-05"],
    ["mmm d, yyyy", "Mar 5, 2027"],
    ["dddd, mmmm dd", "Friday, March 05"],
    ["ddd d.m.yyyy", "Fri 5.3.2027"],
  ])("writes %s", (format, expected) => {
    expect(formatDate(date, format)).toBe(expected);
  });

  it.each(["", "//", "dd/mm/yyyy HH:MM", "h:MM tt", "yyy", "constructor", "ddddd"])("refuses %j", (format) => {
    expect(formatDate(date, format)).toBeNull();
  });
});
