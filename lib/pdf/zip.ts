/**
 * Packs several files into one ZIP, for the split tool's "Download all". Pure TypeScript on top
 * of fflate (MIT), so it runs in the split Web Worker and in Node for unit tests.
 *
 * Files are stored, not compressed: PDFs are already compressed, so deflating them again would
 * cost time for almost no gain.
 */
import { zipSync, type Zippable } from "fflate";

export interface ZipEntry {
  name: string;
  bytes: Uint8Array;
}

/** Entry names must be distinct and flat: fflate turns "/" into folders. */
export function zipFiles(entries: readonly ZipEntry[]): Uint8Array {
  // No prototype, so a name such as "__proto__" is just a name.
  const files: Zippable = Object.create(null) as Zippable;
  for (const { name, bytes } of entries) {
    if (name.length === 0 || /[\\/]/.test(name)) throw new Error("Invalid ZIP entry name");
    if (Object.hasOwn(files, name)) throw new Error("Duplicate ZIP entry name");
    files[name] = bytes;
  }
  return zipSync(files, { level: 0 });
}
