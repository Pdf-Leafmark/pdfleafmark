import { describe, expect, it } from "vitest";
import { readJpegHeader, stripJpegProfile } from "./jpeg-header";
import { fakeJpeg } from "./test-fixtures";

describe("readJpegHeader", () => {
  it.each([1, 3, 4])("reads the size and %i channels", (channels) => {
    expect(readJpegHeader(fakeJpeg({ width: 1200, height: 900, channels }))).toEqual({ width: 1200, height: 900, channels });
  });

  it("skips fill bytes between segments", () => {
    const jpeg = fakeJpeg({ width: 10, height: 20 });
    const filled = Uint8Array.from([...jpeg.subarray(0, 2), 0xff, 0xff, ...jpeg.subarray(2)]);
    expect(readJpegHeader(filled)).toMatchObject({ width: 10, height: 20 });
  });

  it("returns null for anything that is not a readable JPEG", () => {
    const jpeg = fakeJpeg({ width: 10, height: 20 });
    expect(readJpegHeader(new Uint8Array())).toBeNull();
    expect(readJpegHeader(new TextEncoder().encode("not a jpeg"))).toBeNull();
    expect(readJpegHeader(jpeg.subarray(0, 8))).toBeNull();
    expect(readJpegHeader(Uint8Array.from([0xff, 0xd8, 0xff, 0xc0, 0, 1, 0, 0]))).toBeNull(); // length too short
    expect(readJpegHeader(Uint8Array.from([0xff, 0xd8, 1, 2, 3, 4, 5, 6]))).toBeNull(); // no marker
    expect(readJpegHeader(fakeJpeg({ width: 0, height: 20 }))).toBeNull();
  });
});

describe("stripJpegProfile", () => {
  it("removes EXIF and colour profiles and keeps everything else", () => {
    const plain = fakeJpeg({ width: 30, height: 40 });
    const tagged = fakeJpeg({ width: 30, height: 40, extra: [0xe1, 0xe2, 0xe1] });
    expect(tagged.length).toBeGreaterThan(plain.length);
    expect(stripJpegProfile(tagged)).toEqual(plain);
  });

  it("keeps the Adobe marker, which says how the colours are stored", () => {
    const adobe = fakeJpeg({ width: 30, height: 40, extra: [0xee] });
    expect(stripJpegProfile(adobe)).toBe(adobe);
  });

  it("leaves other data alone", () => {
    const text = new TextEncoder().encode("not a jpeg");
    expect(stripJpegProfile(text)).toBe(text);
  });
});
