// SPDX-License-Identifier: AGPL-3.0-only
/** An ArrayBuffer of exactly the bytes' length, without copying when possible. Used to transfer results from workers. */
export function ownBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
    ? (bytes.buffer as ArrayBuffer)
    : bytes.slice().buffer;
}
