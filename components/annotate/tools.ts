import {
  Circle,
  Highlighter,
  Image as ImageIcon,
  MousePointer2,
  MoveUpRight,
  PenLine,
  Signature,
  Slash,
  Square,
  StickyNote,
  Strikethrough,
  Type,
  Underline,
  type LucideIcon,
} from "lucide-react";
import type { AnnotationKind } from "@/lib/analytics/events";
import { isMarkup, type ItemKind } from "@/lib/annotate/items";
import type { NamedColor } from "@/components/tool/color-field";

export type ToolName = "select" | ItemKind;

export const ANNOTATE_TOOLS: readonly { name: ToolName; label: string; icon: LucideIcon }[] = [
  { name: "select", label: "Select", icon: MousePointer2 },
  { name: "highlight", label: "Highlight", icon: Highlighter },
  { name: "underline", label: "Underline", icon: Underline },
  { name: "strikethrough", label: "Strikeout", icon: Strikethrough },
  { name: "text", label: "Text", icon: Type },
  { name: "pen", label: "Pen", icon: PenLine },
  { name: "rectangle", label: "Rectangle", icon: Square },
  { name: "ellipse", label: "Ellipse", icon: Circle },
  { name: "line", label: "Line", icon: Slash },
  { name: "arrow", label: "Arrow", icon: MoveUpRight },
  { name: "image", label: "Image", icon: ImageIcon },
  { name: "note", label: "Note", icon: StickyNote },
  { name: "signature", label: "Signature", icon: Signature },
];

export const toolLabel = (name: ToolName): string => ANNOTATE_TOOLS.find((tool) => tool.name === name)!.label;

/** Tools that draw by dragging. The others place something where the page is pressed. */
export const isDrawing = (tool: ToolName): boolean =>
  isMarkup(tool) || ["pen", "rectangle", "ellipse", "line", "arrow"].includes(tool);

export const hasThickness = (tool: ToolName): boolean => isDrawing(tool) && !isMarkup(tool);

export const HIGHLIGHT_COLORS: readonly NamedColor[] = [
  { name: "Yellow", value: "#fde047" },
  { name: "Green", value: "#86efac" },
  { name: "Blue", value: "#93c5fd" },
  { name: "Pink", value: "#f9a8d4" },
  { name: "Orange", value: "#fdba74" },
];

export const INK_COLORS: readonly NamedColor[] = [
  { name: "Black", value: "#111111" },
  { name: "Red", value: "#dc2626" },
  { name: "Blue", value: "#1d4ed8" },
  { name: "Green", value: "#15803d" },
  { name: "Orange", value: "#c2410c" },
];

/** How an item is counted in analytics. */
export function analyticsKind(kind: ItemKind): AnnotationKind {
  switch (kind) {
    case "rectangle":
    case "ellipse":
    case "line":
    case "arrow":
      return "shape";
    default:
      return kind;
  }
}

/** What the next item will look like. Chosen in the options, and kept while the tool is open. */
export interface Style {
  highlight: string;
  ink: string;
  thickness: number;
  size: number;
  /** A name from the font list. */
  font: string;
  bold: boolean;
  noteOpacity: number;
  imageOpacity: number;
}

export const DEFAULT_STYLE: Style = {
  highlight: HIGHLIGHT_COLORS[0].value,
  ink: INK_COLORS[1].value,
  thickness: 2.5,
  size: 18,
  font: "Geist",
  bold: false,
  noteOpacity: 1,
  imageOpacity: 1,
};
