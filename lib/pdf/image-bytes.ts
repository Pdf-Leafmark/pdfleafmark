// SPDX-License-Identifier: AGPL-3.0-only
/** Changes to image data that browsers can't make themselves. Pure TypeScript. */
import type { ImageFormat } from "./image-plan";

/** Turns pixels (red, green, blue, opacity) grey, as bright as they look to the eye. */
export function makeGrey(data: Uint8ClampedArray): void {
  for (let i = 0; i < data.length; i += 4) {
    const grey = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    data[i] = data[i + 1] = data[i + 2] = grey;
  }
}

/**
 * Notes the resolution in an image made by a canvas, so it prints at the size of the page.
 * Returns the image unchanged if it has an unexpected structure.
 */
export function withDpi(bytes: Uint8Array, format: ImageFormat, dpi: number): Uint8Array {
  return format === "png" ? pngWithDpi(bytes, dpi) : jpgWithDpi(bytes, dpi);
}

const viewOf = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

const join = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
};

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
/** The signature and the header chunk, which always comes first. */
const PNG_HEADER_END = 33;

/** A PNG is a list of chunks: length, name, content, checksum. The "pHYs" chunk holds the resolution. */
function pngWithDpi(bytes: Uint8Array, dpi: number): Uint8Array {
  if (bytes.length < PNG_HEADER_END || PNG_SIGNATURE.some((byte, i) => bytes[i] !== byte)) return bytes;
  const chunk = new Uint8Array(21);
  const view = viewOf(chunk);
  view.setUint32(0, 9);
  chunk.set([0x70, 0x48, 0x59, 0x73], 4); // "pHYs"
  const perMetre = Math.round(dpi / 0.0254);
  view.setUint32(8, perMetre);
  view.setUint32(12, perMetre);
  chunk[16] = 1; // per metre
  view.setUint32(17, crc32(chunk.subarray(4, 17)));
  return join(bytes.subarray(0, PNG_HEADER_END), chunk, withoutPhys(bytes));
}

/** Everything after the header, without a resolution that the browser may have added. */
function withoutPhys(bytes: Uint8Array): Uint8Array {
  const view = viewOf(bytes);
  for (let at = PNG_HEADER_END; at + 12 <= bytes.length; ) {
    const name = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
    const end = at + 12 + view.getUint32(at);
    if (name === "pHYs") return join(bytes.subarray(PNG_HEADER_END, at), bytes.subarray(end));
    if (name === "IDAT") break; // the resolution always comes before the picture
    at = end;
  }
  return bytes.subarray(PNG_HEADER_END);
}

/** The checksum that PNG uses. */
function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** A JPG from a canvas starts with a "JFIF" part, which has a place for the resolution. */
function jpgWithDpi(bytes: Uint8Array, dpi: number): Uint8Array {
  if (bytes.length < 20 || String.fromCharCode(...bytes.subarray(6, 10)) !== "JFIF") return bytes;
  const out = bytes.slice();
  const view = viewOf(out);
  out[13] = 1; // per inch
  view.setUint16(14, Math.round(dpi));
  view.setUint16(16, Math.round(dpi));
  return out;
}
