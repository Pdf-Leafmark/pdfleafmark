import { inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { readPng } from "./png-data";
import { fakeJpeg, makePng } from "./test-fixtures";

describe("readPng", () => {
  it("takes the compressed pixels of simple PNGs", () => {
    const png = readPng(makePng({ width: 4, height: 3 }));
    expect(png).toMatchObject({ width: 4, height: 3, turned: false, direct: { bits: 8, channels: 3, palette: null } });
    expect(inflateSync(png!.direct!.data)).toHaveLength((4 * 3 + 1) * 3);
    expect(readPng(makePng({ width: 4, height: 3, kind: 0 }))?.direct?.channels).toBe(1);
  });

  it("reads the palette", () => {
    expect(readPng(makePng({ width: 4, height: 3, kind: 3 }))?.direct).toMatchObject({
      channels: 1,
      palette: Uint8Array.from([200, 30, 30, 0, 0, 0]),
    });
  });

  it("leaves see-through and interlaced PNGs to a decoder", () => {
    expect(readPng(makePng({ width: 4, height: 3, kind: 6 }))).toMatchObject({ width: 4, direct: null });
    expect(readPng(makePng({ width: 4, height: 3, chunks: [["tRNS", [0, 1, 0, 1, 0, 1]]] }))?.direct).toBeNull();
    const interlaced = makePng({ width: 4, height: 3 });
    interlaced[28] = 1;
    expect(readPng(interlaced)?.direct).toBeNull();
  });

  it("notices a note about how the picture is turned", () => {
    expect(readPng(makePng({ width: 4, height: 3, chunks: [["eXIf", [1]]] }))?.turned).toBe(true);
  });

  it("returns null for anything else", () => {
    const png = makePng({ width: 4, height: 3 });
    expect(readPng(new Uint8Array())).toBeNull();
    expect(readPng(fakeJpeg({ width: 4, height: 3, size: 40 }))).toBeNull();
    expect(readPng(png.subarray(0, png.length - 20))).toBeNull();
    expect(readPng(png.subarray(0, 40))).toBeNull();
    expect(readPng(makePng({ width: 0, height: 3 }))).toBeNull();
  });
});
