import { describe, expect, it } from "vitest";
import { readJpegHeader, readJpegPhoto, stripJpegProfile } from "./jpeg-header";
import { exifSegment, fakeJpeg, jpegSegment, withSegments } from "./test-fixtures";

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

describe("readJpegPhoto", () => {
  const plain = fakeJpeg({ width: 30, height: 40 });
  const letters = (text: string) => [...Buffer.from(text, "latin1")];

  it("keeps the picture data and removes all details", () => {
    const comment = jpegSegment(0xfe, letters("SECRET"));
    const adobe = jpegSegment(0xee, letters("Adobe"));
    const photo = readJpegPhoto(withSegments(plain, exifSegment(6), comment, adobe, jpegSegment(0xed, [1])));
    expect(photo).toMatchObject({ width: 30, height: 40, channels: 3, bits: 8, orientation: 6, profile: null });
    expect(photo?.data).toEqual(withSegments(plain, adobe));
  });

  it("cuts off what comes after the picture", () => {
    expect(readJpegPhoto(Buffer.concat([plain, plain]))?.data).toEqual(plain);
  });

  it("finds the end after restart markers, fill bytes and more segments", () => {
    const body = plain.subarray(0, plain.length - 2);
    const end = [0xff, 0, 0xff, 0xd0, 0xff, 0xff, 0xc4, 0, 4, 0xff, 0xd9, 7, 0xff, 0xd9];
    const steps = Uint8Array.from([...body, ...end]);
    expect(readJpegPhoto(Buffer.concat([steps, plain]))?.data).toEqual(steps);
  });

  it("keeps everything when the end is missing", () => {
    const cut = plain.subarray(0, plain.length - 2);
    expect(readJpegPhoto(cut)?.data).toEqual(cut);
    const inSegment = Uint8Array.from([...cut, 0xff, 0xc4]);
    expect(readJpegPhoto(inSegment)?.data).toEqual(inSegment);
  });

  it("reads little-endian details, and ignores strange ones", () => {
    const little = jpegSegment(0xe1, [...letters("Exif\0\0II*\0"), 8, 0, 0, 0, 1, 0, 0x12, 1, 3, 0, 1, 0, 0, 0, 8, 0, 0, 0]);
    expect(readJpegPhoto(withSegments(plain, little))?.orientation).toBe(8);
    const other = jpegSegment(0xe1, [...letters("Exif\0\0MM\0*"), 0, 0, 0, 8, 0, 9, 1, 0, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0]);
    const far = jpegSegment(0xe1, [...letters("Exif\0\0MM\0*"), 9, 9, 9, 9]);
    for (const segment of [exifSegment(0), exifSegment(9), other, far, jpegSegment(0xe1, letters("Exif\0\0")), jpegSegment(0xe1, letters("http"))]) {
      expect(readJpegPhoto(withSegments(plain, segment))?.orientation).toBe(1);
    }
  });

  describe("colour profile", () => {
    const profile = (space: string) => letters(`${" ".repeat(16)}${space}${" ".repeat(16)}acsp tail`);
    const part = (at: number, count: number, content: number[]) => jpegSegment(0xe2, [...letters("ICC_PROFILE\0"), at, count, ...content]);
    const read = (...segments: number[][]) => readJpegPhoto(withSegments(plain, ...segments))?.profile;

    it("joins its parts in order", () => {
      const all = profile("RGB ");
      expect(read(part(2, 2, all.slice(20)), part(1, 2, all.slice(0, 20)))).toEqual(Uint8Array.from(all));
    });

    it("leaves out one that is incomplete, damaged or for other colours", () => {
      const all = profile("RGB ");
      expect(read(part(1, 2, all))).toBeNull();
      expect(read(part(1, 1, all.slice(0, 30)))).toBeNull();
      expect(read(part(1, 1, profile("CMYK")))).toBeNull();
      expect(read(part(1, 1, profile("GRAY")))).toBeNull();
    });
  });

  it("returns null for anything that is not a JPEG", () => {
    expect(readJpegPhoto(new TextEncoder().encode("not a jpeg"))).toBeNull();
    expect(readJpegPhoto(plain.subarray(0, 9))).toBeNull();
  });
});
