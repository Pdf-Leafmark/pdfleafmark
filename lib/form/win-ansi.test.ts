import { PDFDocument, StandardFonts } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { fitsBuiltInFont } from "./win-ansi";

describe("fitsBuiltInFont", () => {
  it("accepts only what the built-in font can write", async () => {
    const font = await (await PDFDocument.create()).embedFont(StandardFonts.Helvetica);
    let accepted = 0;
    for (let code = 0x20; code < 0x3000; code++) {
      const letter = String.fromCharCode(code);
      if (!fitsBuiltInFont(letter)) continue;
      accepted += 1;
      expect(() => font.encodeText(letter), `U+${code.toString(16)}`).not.toThrow();
    }
    expect(accepted).toBeGreaterThan(200);
  });

  it("refuses other scripts, even one letter", () => {
    expect(fitsBuiltInFont("Zoë paid €5 –\n“fine”")).toBe(true);
    for (const text of ["ঢাকা", "Łódź", "東京", "a😀", "مرحبا"]) expect(fitsBuiltInFont(text)).toBe(false);
  });
});
