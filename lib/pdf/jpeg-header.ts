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

/** How the raw picture has to be turned or mirrored to look right, as EXIF numbers it. 1 is upright. */
export type ExifOrientation = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

export interface JpegPhoto extends JpegHeader {
  /** Bits for each colour of a pixel. PDF can only hold 8. */
  bits: number;
  orientation: ExifOrientation;
  /** ICC colour profile, or null if there is none that fits. */
  profile: Uint8Array | null;
  /** The JPEG with the same picture data, but without details such as where the photo was taken. */
  data: Uint8Array;
}

const APP0 = 0xe0;
const EXIF = 0xe1;
const ICC = 0xe2;
const ADOBE = 0xee;
const COMMENT = 0xfe;

/** Details about the photo. The Adobe segment says how the colours are stored, so it stays. */
const isDetail = (marker: number) => marker === COMMENT || (marker > APP0 && marker <= 0xef && marker !== ADOBE);

const textAt = (bytes: Uint8Array, start: number, length: number) => String.fromCharCode(...bytes.subarray(start, start + length));

/**
 * Reads a photo to put it in a PDF. PDF viewers ignore the orientation and the colour profile inside a
 * JPEG, so they are given separately. Null if the bytes are not a JPEG that can be read.
 */
export function readJpegPhoto(bytes: Uint8Array): JpegPhoto | null {
  const segments = readSegments(bytes);
  const header = readJpegHeader(bytes);
  const scan = segments?.at(-1);
  const frame = segments?.find(({ marker }) => isFrame(marker));
  if (!segments || !header || !scan || !frame) return null;

  const kept = segments.filter(({ marker }) => !isDetail(marker)).map(({ start, end }) => bytes.subarray(start, end));
  const parts = [bytes.subarray(0, 2), ...kept, bytes.subarray(scan.end, pictureEnd(bytes, scan.end))];
  const data = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let to = 0;
  for (const part of parts) {
    data.set(part, to);
    to += part.length;
  }
  return {
    ...header,
    bits: bytes[frame.start + 4],
    orientation: readOrientation(bytes, segments),
    profile: readProfile(bytes, segments, header.channels),
    data,
  };
}

/** Where the picture ends. Phones add more pictures after it, with details of their own. */
function pictureEnd(bytes: Uint8Array, from: number): number {
  let at = from;
  while (at + 1 < bytes.length) {
    const next = bytes[at + 1];
    if (bytes[at] !== 0xff) at += 1;
    else if (next === 0xd9) return at + 2;
    else if (next === 0xff) at += 1;
    // Not markers with a length: a plain 0xff in the picture data, and restart markers.
    else if (next === 0 || (next >= 0xd0 && next <= 0xd7)) at += 2;
    // Pictures that load in steps have more segments between the steps.
    else at += 2 + bytes[at + 2] * 256 + bytes[at + 3];
  }
  return bytes.length;
}

function readOrientation(bytes: Uint8Array, segments: readonly Segment[]): ExifOrientation {
  const segment = segments.find(({ marker, start }) => marker === EXIF && textAt(bytes, start + 4, 6) === "Exif\0\0");
  if (!segment) return 1;
  const exif = bytes.subarray(segment.start + 10, segment.end);
  const view = new DataView(exif.buffer, exif.byteOffset, exif.byteLength);
  const little = textAt(exif, 0, 2) === "II";
  if (exif.length < 8) return 1;
  const list = view.getUint32(4, little);
  if (list + 2 > exif.length) return 1;
  const count = view.getUint16(list, little);
  for (let i = 0; i < count; i++) {
    const entry = list + 2 + i * 12;
    if (entry + 12 > exif.length) break;
    if (view.getUint16(entry, little) !== 0x0112) continue;
    const value = view.getUint16(entry + 8, little);
    return value >= 1 && value <= 8 ? (value as ExifOrientation) : 1;
  }
  return 1;
}

const ICC_NAME = "ICC_PROFILE\0";
/** Name, number of this part, and number of parts. */
const ICC_HEAD = ICC_NAME.length + 2;

/** A large profile is split over several segments. */
function readProfile(bytes: Uint8Array, segments: readonly Segment[], channels: number): Uint8Array | null {
  const parts = segments
    .filter(({ marker, start }) => marker === ICC && textAt(bytes, start + 4, ICC_NAME.length) === ICC_NAME)
    .map(({ start, end }) => bytes.subarray(start + 4, end))
    .sort((a, b) => a[ICC_NAME.length] - b[ICC_NAME.length]);
  const complete = parts.every((part, i) => part[ICC_NAME.length] === i + 1 && part[ICC_NAME.length + 1] === parts.length);
  if (parts.length === 0 || !complete) return null;
  const profile = Uint8Array.from(parts.flatMap((part) => [...part.subarray(ICC_HEAD)]));
  const space = textAt(profile, 16, 4);
  const fits = (space === "RGB " && channels === 3) || (space === "GRAY" && channels === 1);
  return fits && textAt(profile, 36, 4) === "acsp" ? profile : null;
}
