// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Reads a PNG without decoding it. PDF can hold the compressed pixels of most PNGs as they are, which
 * is fast and keeps the file small. Pure, no DOM.
 */

export interface PngData {
  width: number;
  height: number;
  /** Has a note about how the picture is turned, which PDF viewers ignore. */
  turned: boolean;
  /** Null if the pixels need decoding first, because they are see-through or interlaced. */
  direct: { data: Uint8Array; bits: number; channels: 1 | 3; palette: Uint8Array | null } | null;
}

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const GREY = 0;
const COLOR = 2;
const PALETTE = 3;

/** Null if this is not a complete PNG. */
export function readPng(bytes: Uint8Array): PngData | null {
  if (bytes.length < 33 || SIGNATURE.some((byte, i) => bytes[i] !== byte)) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = view.getUint32(16);
  const height = view.getUint32(20);
  const [bits, kind, , , interlaced] = bytes.subarray(24, 29);
  if (width === 0 || height === 0) return null;

  const pixels: Uint8Array[] = [];
  let palette: Uint8Array | null = null;
  let turned = false;
  let transparent = false;
  // A PNG is a list of chunks: length, name, content, checksum.
  for (let at = 8; at + 12 <= bytes.length; ) {
    const name = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
    const end = at + 8 + view.getUint32(at);
    if (end + 4 > bytes.length) return null;
    const content = bytes.subarray(at + 8, end);
    if (name === "IDAT") pixels.push(content);
    else if (name === "PLTE") palette = content;
    else if (name === "tRNS") transparent = true;
    else if (name === "eXIf") turned = true;
    at = end + 4;
  }
  if (pixels.length === 0) return null;

  const simple = !interlaced && !transparent && (kind === GREY || kind === COLOR || (kind === PALETTE && palette !== null));
  if (!simple) return { width, height, turned, direct: null };
  const data = new Uint8Array(pixels.reduce((sum, part) => sum + part.length, 0));
  let to = 0;
  for (const part of pixels) {
    data.set(part, to);
    to += part.length;
  }
  return {
    width,
    height,
    turned,
    direct: { data, bits, channels: kind === COLOR ? 3 : 1, palette: kind === PALETTE ? palette : null },
  };
}
