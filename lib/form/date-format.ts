// SPDX-License-Identifier: AGPL-3.0-only
/** Writes a date in the notation that PDF forms use, such as "dd/mm/yyyy" or "mmm d, yyyy". */

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
] as const;
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

const two = (n: number) => String(n).padStart(2, "0");

const PARTS: Readonly<Record<string, (date: Date) => string>> = {
  d: (date) => String(date.getDate()),
  dd: (date) => two(date.getDate()),
  ddd: (date) => DAYS[date.getDay()].slice(0, 3),
  dddd: (date) => DAYS[date.getDay()],
  m: (date) => String(date.getMonth() + 1),
  mm: (date) => two(date.getMonth() + 1),
  mmm: (date) => MONTHS[date.getMonth()].slice(0, 3),
  mmmm: (date) => MONTHS[date.getMonth()],
  yy: (date) => two(date.getFullYear() % 100),
  yyyy: (date) => String(date.getFullYear()),
};

/** The date in the given format, or null if the format has parts other than day, month and year. */
export function formatDate(date: Date, format: string): string | null {
  const pieces = format.match(/([a-z])\1*|[^a-z]+/gi) ?? [];
  let known = 0;
  let text = "";
  for (const piece of pieces) {
    const part = Object.hasOwn(PARTS, piece) ? PARTS[piece] : undefined;
    if (part) known += 1;
    else if (/[a-z]/i.test(piece)) return null;
    text += part ? part(date) : piece;
  }
  return known > 0 ? text : null;
}
