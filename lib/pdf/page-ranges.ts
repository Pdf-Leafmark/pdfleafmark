/**
 * Page-range text such as "1-3, 5, 8-" (what users type in the split tool). Pure TypeScript.
 *
 * Users count pages from 1; everything returned here counts from 0, like pdf-lib.
 */

/** Inclusive, 0-based. */
export interface PageRange {
  start: number;
  end: number;
}

export type PageRangeError =
  /** Nothing but spaces and commas. */
  | { kind: "empty" }
  /** Not a number or a range, e.g. "abc", "1-2-3", "-3". */
  | { kind: "syntax"; token: string }
  /** Page 0 does not exist. */
  | { kind: "zero"; token: string }
  /** A page after the last one. */
  | { kind: "past-end"; token: string; page: number }
  /** End before start, e.g. "5-3". */
  | { kind: "reversed"; token: string };

export type PageRangeResult = { ok: true; ranges: PageRange[] } | { ok: false; error: PageRangeError };

// "7", "2-5", "8-" (to the last page). Dashes include en and em dashes, which phones auto-insert.
const SINGLE = /^\d+$/;
const RANGE = /^(\d+)\s*[-–—]\s*(\d*)$/;

/**
 * Parses ranges in the order they are typed. Separators are commas or semicolons; spaces are
 * ignored. Repeated or overlapping pages are allowed: a user may want a page twice.
 */
export function parsePageRanges(input: string, pageCount: number): PageRangeResult {
  const tokens = input
    .split(/[,;]/)
    .map((t) => t.trim())
    .filter((t) => t.length > 0);
  if (tokens.length === 0) return { ok: false, error: { kind: "empty" } };

  const ranges: PageRange[] = [];
  for (const token of tokens) {
    let first: number;
    let last: number;
    if (SINGLE.test(token)) {
      first = last = Number(token);
    } else {
      const match = RANGE.exec(token);
      if (!match) return { ok: false, error: { kind: "syntax", token } };
      first = Number(match[1]);
      last = match[2] === "" ? pageCount : Number(match[2]);
    }
    if (first === 0 || last === 0) return { ok: false, error: { kind: "zero", token } };
    if (first > pageCount) return { ok: false, error: { kind: "past-end", token, page: first } };
    if (last > pageCount) return { ok: false, error: { kind: "past-end", token, page: last } };
    if (last < first) return { ok: false, error: { kind: "reversed", token } };
    ranges.push({ start: first - 1, end: last - 1 });
  }
  return { ok: true, ranges };
}

/** Every page index in the ranges, in order, with repeats kept. */
export function rangeIndices({ start, end }: PageRange): number[] {
  return Array.from({ length: end - start + 1 }, (_, i) => start + i);
}

/** The distinct pages covered by any range. */
export function selectedPages(ranges: readonly PageRange[]): Set<number> {
  const pages = new Set<number>();
  for (const range of ranges) for (const i of rangeIndices(range)) pages.add(i);
  return pages;
}

/** Writes 0-based page indices as compact text, sorted and without repeats: [0, 1, 2, 4] -> "1-3, 5". */
export function formatPageRanges(indices: Iterable<number>): string {
  const sorted = [...new Set(indices)].filter((i) => Number.isInteger(i) && i >= 0).sort((a, b) => a - b);
  const parts: string[] = [];
  let i = 0;
  while (i < sorted.length) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] + 1) j += 1;
    parts.push(j === i ? `${sorted[i] + 1}` : `${sorted[i] + 1}-${sorted[j] + 1}`);
    i = j + 1;
  }
  return parts.join(", ");
}

/**
 * Adds a 0-based page to the range text, or removes it if it is already there. Text that is
 * not valid yet counts as no pages. `count` is how many pages are selected afterwards.
 */
export function togglePage(text: string, index: number, pageCount: number): { text: string; added: boolean; count: number } {
  const current = parsePageRanges(text, pageCount);
  const pages = current.ok ? selectedPages(current.ranges) : new Set<number>();
  const added = !pages.delete(index);
  if (added) pages.add(index);
  return { text: formatPageRanges(pages), added, count: pages.size };
}

/** What went wrong and what to do next. The token is the user's own input, shown as plain text. */
export function pageRangeErrorMessage(error: PageRangeError, pageCount: number): string {
  const pages = `This PDF has ${pageCount} ${pageCount === 1 ? "page" : "pages"}.`;
  switch (error.kind) {
    case "empty":
      return "Enter the pages you want, for example 1-3, 5.";
    case "syntax":
      return `"${error.token}" is not a page or a range. Use numbers and dashes, for example 1-3, 5.`;
    case "zero":
      return `Pages start at 1, so "${error.token}" doesn't work. ${pages}`;
    case "past-end":
      return `Page ${error.page} doesn't exist. ${pages}`;
    case "reversed":
      return `"${error.token}" goes backwards. Put the lower page number first.`;
  }
}
