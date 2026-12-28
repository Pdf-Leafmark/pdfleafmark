import { LINE_HEIGHT, type NewItem } from "@/lib/annotate/items";
import {
  NOTE_COLOR,
  NOTE_INK,
  RULE_POSITION,
  RULE_THICKNESS,
  arrowHead,
  noteIcon,
  penCurves,
} from "@/lib/pdf/annotations";
import type { Point } from "@/lib/pdf/page-geometry";
import { faceOf } from "./use-editor";
import type { StoredPicture } from "./use-pictures";

const at = ({ x, y }: Point) => `${x} ${y}`;
const polygon = (points: readonly Point[]) => `M${points.map(at).join("L")}`;

export const strokePath = (points: readonly Point[]): string =>
  `M${at(points[0])}` + penCurves(points).map(({ c1, c2, to }) => `C${at(c1)} ${at(c2)} ${at(to)}`).join("");

/** Extra width around thin lines, so they are easy to press. */
const HIT_WIDTH = 16;

/** An annotation as it will look in the saved PDF. Must match lib/pdf/annotate.ts. */
export function ItemArt({
  item,
  pictures,
  filled = false,
}: {
  item: NewItem;
  pictures: Readonly<Record<string, StoredPicture>>;
  /** The inside of a shape can be pressed too. Otherwise what is under it stays within reach. */
  filled?: boolean;
}) {
  switch (item.kind) {
    case "highlight":
      return item.rects.map((rect, i) => <rect key={i} {...rect} fill={item.color} className="mix-blend-multiply" />);
    case "underline":
    case "strikethrough": {
      const position = RULE_POSITION[item.kind];
      return item.rects.map(({ x, y, width, height }, i) => {
        const line = y + height * position;
        return (
          <g key={i}>
            <rect x={x} y={y} width={width} height={height} fill="transparent" />
            <path d={`M${x} ${line}h${width}`} stroke={item.color} strokeWidth={height * RULE_THICKNESS} />
          </g>
        );
      });
    }
    case "pen":
      return <Stroke d={strokePath(item.points)} color={item.color} width={item.thickness} />;
    case "line":
      return <Stroke d={polygon([item.from, item.to])} color={item.color} width={item.thickness} />;
    case "arrow": {
      const [one, two] = arrowHead(item);
      const d = polygon([item.from, item.to]) + polygon([one, item.to, two]);
      return <Stroke d={d} color={item.color} width={item.thickness} />;
    }
    case "rectangle":
    case "ellipse": {
      const { x, y, width, height } = item;
      const [rx, ry] = [width / 2, height / 2];
      const d =
        item.kind === "rectangle"
          ? `M${x} ${y}h${width}v${height}h${-width}z`
          : `M${x} ${y + ry}a${rx} ${ry} 0 1 0 ${width} 0a${rx} ${ry} 0 1 0 ${-width} 0z`;
      return <Stroke d={d} color={item.color} width={item.thickness} filled={filled} />;
    }
    case "note": {
      const { sheet, writing } = noteIcon(item);
      return (
        <g opacity={item.opacity} strokeLinejoin="round" strokeLinecap="round" stroke={NOTE_INK}>
          <path d={`${polygon(sheet)}z`} fill={NOTE_COLOR} />
          <path d={writing.map(polygon).join("")} />
        </g>
      );
    }
    case "image":
    case "signature": {
      const { x, y, width, height, opacity } = item;
      return (
        <>
          <image href={pictures[item.picture]?.url} x={x} y={y} width={width} height={height} opacity={opacity} preserveAspectRatio="none" />
          {/* See-through, so the gaps in a signature can be grabbed too. */}
          <rect x={x} y={y} width={width} height={height} fill="transparent" />
        </>
      );
    }
    case "text": {
      const { x, y, width, height, size, color, baseline } = item;
      const { family, weight } = faceOf(item);
      return (
        <>
          <rect x={x} y={y} width={width} height={height} fill="transparent" />
          {item.text.split("\n").map((line, i) => (
            <text
              key={i}
              x={x}
              y={y + size * (baseline + i * LINE_HEIGHT)}
              fontSize={size}
              fontWeight={weight}
              fill={color}
              className="whitespace-pre"
              style={{ fontFamily: `${family}, sans-serif` }}
            >
              {line}
            </text>
          ))}
        </>
      );
    }
  }
}

function Stroke({ d, color, width, filled = false }: { d: string; color: string; width: number; filled?: boolean }) {
  return (
    <g fill="none" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} stroke="transparent" strokeWidth={Math.max(HIT_WIDTH, width)} fill={filled ? "transparent" : "none"} />
      <path d={d} stroke={color} strokeWidth={width} />
    </g>
  );
}
