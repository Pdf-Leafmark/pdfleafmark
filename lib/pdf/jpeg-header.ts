// SPDX-License-Identifier: AGPL-3.0-only
/** Reads and trims the start of a JPEG, without decoding it. Pure, no DOM. */

export interface JpegHeader {
  width: number;
  height: number;
  /** 1 for grey, 3 for colour, 4 for CMYK. */
  channels: number;
}

interface Segment {
  marker: number;
  /** Where the segment starts, at its 0xff byte. */
  start: number;
  end: number;
}

const START_OF_SCAN = 0xda;

/** Start-of-frame markers, which hold the size. 0xc4, 0xc8 and 0xcc are something else. */
const isFrame = (marker: number) => marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);

/** The segments before the picture data, or null if this is not a JPEG. */
function readSegments(bytes: Uint8Array): Segment[] | null {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  const segments: Segment[] = [];
  let at = 2;
  while (at + 4 <= bytes.length) {
    if (bytes[at] !== 0xff) return null;
    const marker = bytes[at + 1];
    if (marker === 0xff) {
      at += 1; // a fill byte
      continue;
    }
    const end = at + 2 + bytes[at + 2] * 256 + bytes[at + 3];
    if (end < at + 4 || end > bytes.length) return null;
    segments.push({ marker, start: at, end });
    if (marker === START_OF_SCAN) return segments;
    at = end;
  }
  return null;
}

/** Null if the bytes are not a JPEG that can be read. */
export function readJpegHeader(bytes: Uint8Array): JpegHeader | null {
  const frame = readSegments(bytes)?.find(({ marker }) => isFrame(marker));
  if (!frame || frame.end - frame.start < 10) return null;
  const at = frame.start;
  const height = bytes[at + 5] * 256 + bytes[at + 6];
  const width = bytes[at + 7] * 256 + bytes[at + 8];
  const channels = bytes[at + 9];
  return width > 0 && height > 0 ? { width, height, channels } : null;
}

/**
 * The JPEG without its EXIF details and colour profile. PDF viewers ignore both, but browsers use
 * them to turn the picture and change its colours. Returns the same bytes if there are none.
 */
export function stripJpegProfile(bytes: Uint8Array): Uint8Array {
  const dropped = readSegments(bytes)?.filter(({ marker }) => marker === 0xe1 || marker === 0xe2) ?? [];
  if (dropped.length === 0) return bytes;
  const out = new Uint8Array(bytes.length - dropped.reduce((sum, { start, end }) => sum + end - start, 0));
  let from = 0;
  let to = 0;
  for (const { start, end } of [...dropped, { start: bytes.length, end: bytes.length }]) {
    out.set(bytes.subarray(from, start), to);
    to += start - from;
    from = end;
  }
  return out;
}
