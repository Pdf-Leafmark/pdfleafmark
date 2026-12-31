import { crc32 } from "node:zlib";
import { describe, expect, it } from "vitest";
import { makeGrey, withDpi } from "./image-bytes";

const chunk = (name: string, content: Buffer) => {
  const body = Buffer.concat([Buffer.from(name, "latin1"), content]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(content.length);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, checksum]);
};
const SIGNATURE = Buffer.from("89504e470d0a1a0a", "hex");
const HEADER = chunk("IHDR", Buffer.from("00000001000000010802000000", "hex"));
const png = (...chunks: Buffer[]) =>
  new Uint8Array(Buffer.concat([SIGNATURE, HEADER, ...chunks, chunk("IDAT", Buffer.from("pHYs is no chunk here")), chunk("IEND", Buffer.alloc(0))]));

/** 300 dpi is 11,811 dots per metre. */
const PHYS = chunk("pHYs", Buffer.from("00002e2300002e2301", "hex"));

describe("withDpi", () => {
  it("adds the resolution to a PNG, with a valid checksum", () => {
    expect(withDpi(png(), "png", 300)).toEqual(png(PHYS));
  });

  it("replaces a resolution that the browser added", () => {
    const other = chunk("pHYs", Buffer.from("00000b1300000b1301", "hex"));
    const colours = chunk("sRGB", Buffer.from([0]));
    expect(withDpi(png(colours, other), "png", 300)).toEqual(png(PHYS, colours));
  });

  it("sets the resolution of a JPG, without changing the original", () => {
    const jpg = new Uint8Array(Buffer.from("ffd8ffe000104a46494600010100000100010000ffdb0043", "hex"));
    const before = jpg.slice();
    expect(Buffer.from(withDpi(jpg, "jpg", 150)).toString("hex")).toBe("ffd8ffe000104a46494600010101009600960000ffdb0043");
    expect(jpg).toEqual(before);
  });

  it("leaves images with an unexpected structure alone", () => {
    const odd = new Uint8Array(40).fill(7);
    expect(withDpi(odd, "png", 300)).toBe(odd);
    expect(withDpi(odd, "jpg", 300)).toBe(odd);
    expect(withDpi(new Uint8Array(3), "png", 300)).toHaveLength(3);
  });

  it("survives a chunk with a wrong length", () => {
    const broken = png(chunk("tEXt", Buffer.from("hello")));
    new DataView(broken.buffer).setUint32(33, 0xffffffff);
    expect(withDpi(broken, "png", 300)).toHaveLength(broken.length + 21);
  });
});

describe("makeGrey", () => {
  it("keeps how bright each pixel looks, and its opacity", () => {
    const data = new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 128, 0, 0, 255, 0, 255, 255, 255, 255]);
    makeGrey(data);
    expect([...data]).toEqual([76, 76, 76, 255, 150, 150, 150, 128, 29, 29, 29, 0, 255, 255, 255, 255]);
  });
});
