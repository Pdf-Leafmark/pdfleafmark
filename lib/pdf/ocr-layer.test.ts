import { PDFDocument, PDFRawStream, PDFArray, decodePDFRawStream, degrees, type PDFPage } from "pdf-lib";
import { describe, expect, it } from "vitest";
import type { OcrPage } from "@/lib/ocr/page-words";
import { addOcrLayer, linePieces } from "./ocr-layer";
import { corruptPdf, makeEncryptedPdf, makePdf, pageWidths } from "./test-fixtures";

/** A page of 300 x 400 points read at 2 pixels per point, with one word 40 points wide and 10 tall. */
const read = (changes: Partial<OcrPage> = {}): OcrPage => ({
  index: 0,
  width: 600,
  height: 800,
  angle: 0,
  lines: [{ height: 20, words: [{ text: "gate", left: 100, right: 180, bottom: 100 }] }],
  ...changes,
});

function content(page: PDFPage): string {
  const streams = page.node.Contents();
  const list = streams instanceof PDFArray ? streams.asArray().map((ref) => page.doc.context.lookup(ref)) : [streams];
  return list
    .map((stream) => (stream instanceof PDFRawStream ? Buffer.from(decodePDFRawStream(stream).decode()).toString("latin1") : ""))
    .join("\n");
}

/** Every piece of invisible text: its text, matrix, font size and stretch. */
async function layer(bytes: Uint8Array, index = 0) {
  const doc = await PDFDocument.load(bytes);
  const text = content(doc.getPage(index));
  const invisible = text.slice(text.indexOf("3 Tr"));
  let size = 0;
  return [...invisible.matchAll(/ ([\d.]+) Tf|([-\d.e ]+) Tm\s+([\d.]+) Tz\s+<([0-9A-Fa-f]+)> Tj/g)].flatMap((m) => {
    if (m[1]) size = Number(m[1]);
    if (!m[4]) return [];
    const codes = m[4].match(/.{4}/g)!.map((hex) => Number.parseInt(hex, 16));
    return [{ text: String.fromCharCode(...codes), matrix: m[2].trim().split(/\s+/).map(Number), size, stretch: Number(m[3]) }];
  });
}

const expectMatrix = (actual: number[], expected: number[]) =>
  expected.forEach((value, i) => expect(actual[i], `matrix[${i}]`).toBeCloseTo(value, 3));

describe("addOcrLayer", () => {
  it("puts a word where it is printed, at its size", async () => {
    const { bytes, pageCount } = await addOcrLayer(await makePdf([{ width: 300 }]), [read()]);
    expect(pageCount).toBe(1);
    const [word] = await layer(bytes);
    expect(word.text).toBe("gate");
    expectMatrix(word.matrix, [1, 0, 0, 1, 50, 350]);
    expect(word.size).toBeCloseTo(10);
    // 4 letters of 5 points, stretched to 40 points.
    expect(word.stretch).toBeCloseTo(200);
  });

  it.each<[90 | 180 | 270, number[]]>([
    [90, [0, 1, -1, 0, 50, 50]],
    [180, [-1, 0, 0, -1, 250, 50]],
    [270, [0, -1, 1, 0, 350, 250]],
  ])("follows a page that is turned by %i degrees", async (rotate, matrix) => {
    const sideways = rotate !== 180;
    const source = await makePdf([{ width: sideways ? 400 : 300, height: sideways ? 300 : 400, rotate }]);
    // In every case the page as shown is 300 x 400, so the same picture was read.
    const [word] = await layer((await addOcrLayer(source, [read()])).bytes);
    expectMatrix(word.matrix, matrix);
  });

  it("measures from the visible part of a cropped page", async () => {
    const doc = await PDFDocument.create();
    doc.addPage([500, 600]).setCropBox(100, 50, 300, 400);
    const [word] = await layer((await addOcrLayer(await doc.save(), [read()])).bytes);
    expectMatrix(word.matrix, [1, 0, 0, 1, 150, 400]);
  });

  it("puts words back on the lines of a crooked scan, and keeps each word level", async () => {
    const words = [{ text: "gate", left: 100, right: 180, bottom: 100 }, { text: "open", left: 400, right: 480, bottom: 100 }];
    const page = read({ angle: -0.03, lines: [{ height: 20, words }] });
    const pieces = (await layer((await addOcrLayer(await makePdf([{ width: 300 }]), [page])).bytes)).filter(({ text }) => text !== " ");
    pieces.forEach(({ matrix }, n) => {
      expectMatrix(matrix, [1, 0, 0, 1]);
      // The middle of the word, turned clockwise around the centre of the page.
      const [x, y] = [[70, 220][n] - 150, 50 - 200];
      expect(matrix[4] + 20).toBeCloseTo(150 + x * Math.cos(0.03) - y * Math.sin(0.03), 3);
      expect(matrix[5]).toBeCloseTo(200 - (x * Math.sin(0.03) + y * Math.cos(0.03)), 3);
    });
  });

  it("keeps any script, including letters outside the basic range", async () => {
    const words = ["গ্রন্থাগার", "图书馆", "𠮷", "é"];
    const lines = words.map((text, i) => ({ height: 20, words: [{ text, left: 10, right: 90, bottom: i * 30 + 20 }] }));
    const pieces = await layer((await addOcrLayer(await makePdf([{ width: 300 }]), [read({ lines })])).bytes);
    expect(pieces.map(({ text }) => text)).toEqual(words);
  });

  it("changes only the pages that were read, and keeps what was on them", async () => {
    const source = await makePdf([{ width: 300 }, { width: 301 }, { width: 302 }]);
    const { bytes, pageCount } = await addOcrLayer(source, [read({ index: 1 }), read({ index: 2, lines: [] })]);
    expect(pageCount).toBe(3);
    expect(await pageWidths(bytes)).toEqual([300, 301, 302]);
    const [before, after] = [await PDFDocument.load(source), await PDFDocument.load(bytes)];
    expect(content(after.getPage(0))).toBe(content(before.getPage(0)));
    expect(content(after.getPage(1))).toContain(content(before.getPage(1)));
    expect(content(after.getPage(2))).not.toContain("3 Tr");
  });

  it("adds little to the file", async () => {
    const source = await makePdf([{ width: 300 }]);
    const { bytes } = await addOcrLayer(source, [read()]);
    expect(bytes.length - source.length).toBeLessThan(3000);
  });

  it("reports progress", async () => {
    const steps: number[][] = [];
    await addOcrLayer(await makePdf([{ width: 300 }]), [read()], { onProgress: (...step) => steps.push(step) });
    expect(steps).toEqual([[1, 2], [2, 2]]);
  });

  it("refuses protected and damaged files, and pages that do not exist", async () => {
    await expect(addOcrLayer(await makeEncryptedPdf(), [read()])).rejects.toMatchObject({ reason: "encrypted" });
    await expect(addOcrLayer(corruptPdf(), [read()])).rejects.toMatchObject({ reason: "invalid" });
    await expect(addOcrLayer(await makePdf([{ width: 300 }]), [read({ index: 1 })])).rejects.toMatchObject({ reason: "range" });
  });

  it("reports a page whose content cannot be changed as invalid", async () => {
    const doc = await PDFDocument.create();
    doc.addPage([300, 400]).setRotation(degrees(0));
    const source = await doc.save();
    await expect(addOcrLayer(source, [read({ lines: [{ height: 1, words: null as never }] })])).rejects.toMatchObject({
      reason: "invalid",
    });
  });
});

describe("linePieces", () => {
  it("fills the gap between words with a space", () => {
    const words = [{ text: "the", left: 0, right: 30, bottom: 9 }, { text: "gate", left: 40, right: 80, bottom: 9 }];
    expect(linePieces({ words })).toEqual([words[0], { text: " ", left: 30, right: 40, bottom: 9 }, words[1]]);
  });

  it("writes right-to-left lines as they appear on the page, and leaves numbers alone", () => {
    const words = [{ text: "باب", left: 200, right: 260, bottom: 9 }, { text: "12", left: 160, right: 180, bottom: 9 }, { text: "كتب", left: 90, right: 150, bottom: 9 }];
    expect(linePieces({ words })).toEqual([
      { text: "بتك", left: 90, right: 150, bottom: 9 },
      { text: " ", left: 150, right: 160, bottom: 9 },
      { text: "12", left: 160, right: 180, bottom: 9 },
      { text: " ", left: 180, right: 200, bottom: 9 },
      { text: "باب", left: 200, right: 260, bottom: 9 },
    ]);
    expect(linePieces({ words: [{ text: "و2.5", left: 0, right: 40, bottom: 9 }] })[0].text).toBe("2.5و");
  });

  it("does not let words overlap", () => {
    const words = [{ text: "one", left: 0, right: 34, bottom: 9 }, { text: "two", left: 30, right: 60, bottom: 9 }];
    expect(linePieces({ words })).toEqual([{ text: "one", left: 0, right: 30, bottom: 9 }, { text: " ", left: 30, right: 30, bottom: 9 }, words[1]]);
  });

  it("joins Chinese and Japanese words without a space, a gap or an overlap", () => {
    const words = [{ text: "图", left: 0, right: 20, bottom: 9 }, { text: "书", left: 24, right: 60, bottom: 9 }, { text: "馆", left: 50, right: 80, bottom: 9 }];
    expect(linePieces({ words })).toEqual([{ text: "图", left: 0, right: 24, bottom: 9 }, { text: "书", left: 24, right: 50, bottom: 9 }, words[2]]);
  });
});
