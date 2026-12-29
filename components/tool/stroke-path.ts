import { penCurves } from "@/lib/pdf/annotations";
import type { Point } from "@/lib/pdf/page-geometry";

export const at = ({ x, y }: Point) => `${x} ${y}`;

/** The SVG path of a pen stroke. */
export const strokePath = (points: readonly Point[]): string =>
  `M${at(points[0])}` + penCurves(points).map(({ c1, c2, to }) => `C${at(c1)} ${at(c2)} ${at(to)}`).join("");
