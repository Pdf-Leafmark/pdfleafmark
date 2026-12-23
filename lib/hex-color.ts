// SPDX-License-Identifier: AGPL-3.0-only
const SHORT = /^#?([0-9a-f])([0-9a-f])([0-9a-f])$/i;
const LONG = /^#?([0-9a-f]{6})$/i;

/** Reads a typed colour code such as "#1d4ed8", "1D4ED8" or "#fff" as "#rrggbb", or null if it is not one. */
export function parseHexColor(text: string): string | null {
  const trimmed = text.trim();
  const long = LONG.exec(trimmed);
  if (long) return `#${long[1]}`.toLowerCase();
  const short = SHORT.exec(trimmed);
  return short ? `#${short.slice(1).map((digit) => digit + digit).join("")}`.toLowerCase() : null;
}
