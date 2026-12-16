import { describe, expect, it } from "vitest";
import { unzipSync } from "fflate";
import { zipFiles } from "./zip";
import { makeNumberedPdf } from "./test-fixtures";

describe("zipFiles", () => {
  it("packs files that unzip to the same bytes and names", async () => {
    const a = await makeNumberedPdf(100, 2);
    const b = await makeNumberedPdf(200, 1);
    const zip = zipFiles([
      { name: "report-pages-1-2.pdf", bytes: a },
      { name: "Résumé 履歴書-page-3.pdf", bytes: b },
    ]);

    // "PK\x03\x04": a ZIP local file header.
    expect([...zip.slice(0, 4)]).toEqual([0x50, 0x4b, 0x03, 0x04]);
    const files = unzipSync(zip);
    expect(Object.keys(files).sort()).toEqual(["Résumé 履歴書-page-3.pdf", "report-pages-1-2.pdf"].sort());
    expect(files["report-pages-1-2.pdf"]).toEqual(a);
    expect(files["Résumé 履歴書-page-3.pdf"]).toEqual(b);
  });

  it("stores PDFs without compressing them", async () => {
    const a = await makeNumberedPdf(100, 50);
    const zip = zipFiles([{ name: "a.pdf", bytes: a }]);
    expect(zip.length).toBeGreaterThan(a.length);
  });

  it("treats __proto__ as an ordinary name", () => {
    const zip = zipFiles([{ name: "__proto__", bytes: new Uint8Array([1, 2, 3]) }]);
    expect(Object.keys(unzipSync(zip))).toEqual(["__proto__"]);
  });

  it("rejects duplicate, empty and folder names", () => {
    const bytes = new Uint8Array([1]);
    expect(() => zipFiles([{ name: "a.pdf", bytes }, { name: "a.pdf", bytes }])).toThrow("Duplicate");
    expect(() => zipFiles([{ name: "", bytes }])).toThrow("Invalid");
    expect(() => zipFiles([{ name: "dir/a.pdf", bytes }])).toThrow("Invalid");
    expect(() => zipFiles([{ name: "..\\a.pdf", bytes }])).toThrow("Invalid");
  });
});
