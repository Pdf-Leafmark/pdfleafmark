import { describe, expect, it } from "vitest";
import { imageType, isLossless } from "./image-type";
import { fakeJpeg, makePng } from "./test-fixtures";

const bytes = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0));
const container = (...brands: string[]) => bytes(`\0\0\0${String.fromCharCode(8 + brands.length * 4)}ftyp${brands.join("")}`);
/** `parts` are names with their content. */
const webp = (...parts: [string, string][]) =>
  bytes(`RIFF\0\0\0\0WEBP${parts.map(([name, content]) => `${name}${String.fromCharCode(content.length)}\0\0\0${content}${content.length % 2 ? "\0" : ""}`).join("")}`);

describe("imageType", () => {
  it.each([
    ["image/jpeg", fakeJpeg({ width: 1, height: 1 })],
    ["image/png", makePng({ width: 1, height: 1 })],
    ["image/gif", bytes("GIF89a")],
    ["image/bmp", bytes("BM....")],
    ["image/webp", webp(["VP8 ", "x"])],
    ["image/avif", container("avif", "\0\0\0\0", "mif1")],
    ["image/avif", container("mif1", "\0\0\0\0", "avif")],
    ["image/heic", container("heic", "\0\0\0\0", "mif1", "heic")],
    ["image/heic", container("mif1", "\0\0\0\0", "heic")],
  ])("recognises %s", (type, file) => expect(imageType(file)).toBe(type));

  it.each(["", "%PDF-1.7", "<svg xmlns=", "RIFF\0\0\0\0WAVE"])("refuses %j", (text) => expect(imageType(bytes(text))).toBeNull());
  it("refuses videos in the same container", () => expect(imageType(container("isom", "\0\0\0\0", "mp42"))).toBeNull());
});

describe("isLossless", () => {
  it("knows which images were saved without loss", () => {
    expect(isLossless(makePng({ width: 1, height: 1 }))).toBe(true);
    expect(isLossless(bytes("GIF89a"))).toBe(true);
    expect(isLossless(fakeJpeg({ width: 1, height: 1 }))).toBe(false);
    expect(isLossless(webp(["VP8X", "abc"], ["VP8L", "x"]))).toBe(true);
    expect(isLossless(webp(["VP8X", "abc"], ["VP8 ", "x"]))).toBe(false);
  });
});
