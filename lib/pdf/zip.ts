/**
 * Packs several files into one ZIP, for the "Download all" of the tools that make several files. Pure TypeScript on top
 * of fflate (MIT), so it runs in Web Workers and in Node for unit tests.
 *
 * Files are stored, not compressed: PDFs and images are already compressed, so deflating them again would
 * cost time for almost no gain.
 */
import { Zip, ZipDeflate, zipSync, type Zippable } from "fflate";

export interface ZipEntry {
  name: string;
  bytes: Uint8Array;
}

function checkName(name: string) {
  if (name.length === 0 || /[\\/]/.test(name)) throw new Error("Invalid ZIP entry name");
}

/** Entry names must be distinct and flat: fflate turns "/" into folders. */
export function zipFiles(entries: readonly ZipEntry[]): Uint8Array {
  // No prototype, so a name such as "__proto__" is just a name.
  const files: Zippable = Object.create(null) as Zippable;
  for (const { name, bytes } of entries) {
    checkName(name);
    if (Object.hasOwn(files, name)) throw new Error("Duplicate ZIP entry name");
    files[name] = bytes;
  }
  return zipSync(files, { level: 0 });
}

/**
 * Packs files one after the other, so they never have to be in memory together. The ZIP comes out in pieces.
 * Entry names must be distinct and flat.
 */
export function zipInSteps(onPiece: (piece: Uint8Array) => void) {
  const names = new Set<string>();
  const zip = new Zip((error, piece) => {
    if (error) throw error;
    onPiece(piece);
  });
  return {
    add({ name, bytes }: ZipEntry) {
      checkName(name);
      if (names.has(name)) throw new Error("Duplicate ZIP entry name");
      names.add(name);
      // Level 0 stores the bytes, in a form that every ZIP program can read from a ZIP made in pieces.
      const entry = new ZipDeflate(name, { level: 0 });
      zip.add(entry);
      entry.push(bytes, true);
    },
    finish: () => zip.end(),
  };
}
