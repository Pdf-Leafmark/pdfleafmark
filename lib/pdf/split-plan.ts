/**
 * Turns the split tool's settings into output files: which pages go into each, and what each
 * is called. Pure TypeScript.
 *
 * Names are built from the user's own file name and only used for the browser's download
 * attribute. They are never sent anywhere, including analytics.
 */
import { formatPageRanges, rangeIndices, type PageRange } from "./page-ranges";

export type SplitMode =
  /** The pages the user typed or picked. */
  | "ranges"
  /** Each page becomes its own file. */
  | "every-page";

export interface SplitPlanInput {
  mode: SplitMode;
  /** Used in "ranges" mode. */
  ranges: readonly PageRange[];
  /** "ranges" mode only: true puts all ranges into one PDF, false makes one file per range. */
  combine: boolean;
  pageCount: number;
  /** The source file's name, e.g. "report.pdf". */
  fileName: string;
}

export interface SplitPlan {
  /** 0-based page indices for each output. */
  groups: number[][];
  /** File name of each output, unique, in the same order. */
  names: string[];
  /** Name for the ZIP of all outputs, or null when there is only one output. */
  zipName: string | null;
}

const MAX_BASE_LENGTH = 80;
/** Longest page label in a name before it is replaced by a generic one. */
const MAX_LABEL_LENGTH = 40;

// Path separators and characters Windows does not allow, control characters, and bidi controls
// (which can make "evil\u202efdp.exe" display as "evilexe.pdf").
const UNSAFE = /[\\/:*?"<>|\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;

/** A file-name stem that is safe to use in a download name, from an untrusted file name. */
export function safeBaseName(fileName: string): string {
  const stem = fileName
    .replace(/\.pdf$/i, "")
    .replace(UNSAFE, "-")
    .replace(/\s+/g, " ")
    .replace(/^[\s.-]+|[\s.-]+$/g, "");
  const capped = Array.from(stem).slice(0, MAX_BASE_LENGTH).join("").replace(/[\s.-]+$/, "");
  return capped.length > 0 ? capped : "document";
}

/** "page-3" for one page, "pages-1-3" for a run, used inside names. */
function rangeLabel({ start, end }: PageRange): string {
  return start === end ? `page-${start + 1}` : `pages-${start + 1}-${end + 1}`;
}

/** Appends (2), (3), ... to repeated names so every output, and every ZIP entry, is distinct. */
/** Makes repeated ".pdf" names distinct: "a.pdf", "a (2).pdf". */
export function uniqueNames(names: readonly string[]): string[] {
  const used = new Set<string>();
  return names.map((name) => {
    let candidate = name;
    for (let n = 2; used.has(candidate); n++) candidate = name.replace(/\.pdf$/, ` (${n}).pdf`);
    used.add(candidate);
    return candidate;
  });
}

export function planSplit({ mode, ranges, combine, pageCount, fileName }: SplitPlanInput): SplitPlan {
  const base = safeBaseName(fileName);
  let groups: number[][];
  let names: string[];

  if (mode === "every-page") {
    const width = String(pageCount).length;
    groups = Array.from({ length: pageCount }, (_, i) => [i]);
    // Zero-padded so file managers sort page-02 before page-10.
    names = groups.map((_, i) => `${base}-page-${String(i + 1).padStart(width, "0")}.pdf`);
  } else if (combine) {
    groups = ranges.length > 0 ? [ranges.flatMap(rangeIndices)] : [];
    const single = ranges.length === 1 ? rangeLabel(ranges[0]) : null;
    const label = single ?? `pages-${formatPageRanges(groups[0] ?? []).replace(/, /g, "_")}`;
    names = groups.map(() => `${base}-${label.length <= MAX_LABEL_LENGTH ? label : "selected-pages"}.pdf`);
  } else {
    groups = ranges.map(rangeIndices);
    names = ranges.map((range) => `${base}-${rangeLabel(range)}.pdf`);
  }

  return {
    groups,
    names: uniqueNames(names),
    zipName: groups.length > 1 ? `${base}-split.zip` : null,
  };
}
