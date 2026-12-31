import { describe, expect, it } from "vitest";
import { unzipSync } from "fflate";
import { zipFiles, zipInSteps } from "./zip";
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

describe("zipInSteps", () => {
  const pack = (entries: { name: string; bytes: Uint8Array }[]) => {
    const pieces: Uint8Array[] = [];
    const zip = zipInSteps((piece) => pieces.push(piece.slice()));
    entries.forEach(zip.add);
    zip.finish();
    return new Uint8Array(Buffer.concat(pieces));
  };

  it("packs files that unzip to the same bytes and names", () => {
    const large = new Uint8Array(200_000).map((_, i) => (i * 7919) % 251);
    const files = unzipSync(pack([{ name: "r\u00e9sum\u00e9-page-1.png", bytes: large }, { name: "b.png", bytes: new Uint8Array([1, 2]) }]));
    expect(Object.keys(files)).toEqual(["r\u00e9sum\u00e9-page-1.png", "b.png"]);
    expect(files["r\u00e9sum\u00e9-page-1.png"]).toEqual(large);
    expect(files["b.png"]).toEqual(new Uint8Array([1, 2]));
  });

  it("rejects duplicate and folder names", () => {
    const bytes = new Uint8Array([1]);
    expect(() => pack([{ name: "a.png", bytes }, { name: "a.png", bytes }])).toThrow("Duplicate");
    expect(() => pack([{ name: "../a.png", bytes }])).toThrow("Invalid");
  });
});
