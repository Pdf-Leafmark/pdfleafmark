// SPDX-License-Identifier: AGPL-3.0-only
/** Recognises image files by their first bytes, whatever they are called. Pure, no DOM. */

export type ImageType = "image/jpeg" | "image/png" | "image/gif" | "image/bmp" | "image/webp" | "image/avif" | "image/heic";

const text = (bytes: Uint8Array, start: number, end: number) => String.fromCharCode(...bytes.subarray(start, end));

/** Brands of HEIC photos. "mif1" is also used by AVIF files, which name "avif" too. */
const HEIC_BRANDS = ["heic", "heix", "heim", "heis", "hevc", "hevx", "mif1", "msf1"];

/** HEIC and AVIF share a container, which starts with a list of brands. */
function containerType(bytes: Uint8Array): ImageType | null {
  const end = Math.min(bytes.length, bytes[2] * 256 + bytes[3], 64);
  const brands: string[] = [];
  for (let at = 8; at + 4 <= end; at += 4) brands.push(text(bytes, at, at + 4));
  if (brands.includes("avif") || brands.includes("avis")) return "image/avif";
  return brands.some((brand) => HEIC_BRANDS.includes(brand)) ? "image/heic" : null;
}

/** Null if the bytes are none of these. The first 64 bytes are enough. */
export function imageType(bytes: Uint8Array): ImageType | null {
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return "image/jpeg";
  if (text(bytes, 0, 8) === "\x89PNG\r\n\x1a\n") return "image/png";
  if (text(bytes, 0, 4) === "GIF8") return "image/gif";
  if (text(bytes, 0, 2) === "BM") return "image/bmp";
  if (text(bytes, 0, 4) === "RIFF" && text(bytes, 8, 12) === "WEBP") return "image/webp";
  return text(bytes, 4, 8) === "ftyp" ? containerType(bytes) : null;
}

/** True for images that were saved without loss, so they should stay that way. */
export function isLossless(bytes: Uint8Array): boolean {
  const type = imageType(bytes);
  if (type !== "image/webp") return type === "image/png" || type === "image/gif" || type === "image/bmp";
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // A WebP is a list of parts: name, length, content. "VP8L" is a picture without loss.
  for (let at = 12; at + 8 <= bytes.length; ) {
    if (text(bytes, at, at + 4) === "VP8L") return true;
    const length = view.getUint32(at + 4, true);
    at += 8 + length + (length % 2);
  }
  return false;
}
