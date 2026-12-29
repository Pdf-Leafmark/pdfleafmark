"use client";

import { useId } from "react";
import { ImagePlus, PenLine, Plus } from "lucide-react";
import { ColorField, FIELD, INK_COLORS } from "@/components/tool/color-field";
import { RadioPills } from "@/components/tool/radio-pills";
import { Slider } from "@/components/tool/slider";
import { Button } from "@/components/ui/button";
import { FONT_GROUPS, findFont } from "@/components/watermark/fonts";
import { isMarkup } from "@/lib/annotate/items";
import { cn } from "@/lib/utils";
import { HIGHLIGHT_COLORS, hasThickness, type ToolName } from "./tools";
import type { Editor } from "./use-editor";

const THICKNESSES = [
  { value: "1.5", label: "Thin" },
  { value: "2.5", label: "Medium" },
  { value: "5", label: "Thick" },
] as const;

const SIZES = [
  { value: "12", label: "Small" },
  { value: "18", label: "Medium" },
  { value: "28", label: "Large" },
] as const;

/** Lets a long label wrap in the slim panel beside the page. */
const WRAPS = "md:h-auto md:min-h-11 md:px-3 md:whitespace-normal";

interface ToolOptionsProps {
  editor: Editor;
  /** The page being looked at has text that marks can snap to. */
  hasText: boolean;
  hasImage: boolean;
  hasSignature: boolean;
  onChooseImage: () => void;
  onSignature: () => void;
  /** Places something in the middle of the page, for people who don't use a pointer. */
  onInsert: () => void;
}

/** The look of the selected annotation, or of the next one. */
export function ToolOptions(props: ToolOptionsProps) {
  const { editor, hasImage, hasSignature, onChooseImage, onSignature, onInsert } = props;
  const { selected, style, applyStyle } = editor;
  const kind: ToolName = selected?.kind ?? editor.tool;
  const usesInk = kind === "text" || kind === "underline" || kind === "strikethrough" || hasThickness(kind);
  const canInsert =
    !selected && kind !== "select" && kind !== "pen" && !(isMarkup(kind) && props.hasText) && (kind !== "image" || hasImage) && (kind !== "signature" || hasSignature);

  return (
    <div className="flex flex-col gap-4 text-sm">
      {kind === "highlight" && (
        <ColorField
          name="annotate-highlight"
          colors={HIGHLIGHT_COLORS}
          color={style.highlight}
          onChange={(highlight) => applyStyle({ highlight })}
        />
      )}
      {usesInk && <ColorField name="annotate-ink" colors={INK_COLORS} color={style.ink} onChange={(ink) => applyStyle({ ink })} />}
      {hasThickness(kind) && (
        <RadioPills
          legend="Thickness"
          name="annotate-thickness"
          options={THICKNESSES}
          value={String(style.thickness) as (typeof THICKNESSES)[number]["value"]}
          onChange={(thickness) => applyStyle({ thickness: Number(thickness) })}
        />
      )}
      {kind === "text" && <TextOptions editor={editor} />}
      {(kind === "note" || kind === "image") && (
        <Slider
          label="Opacity"
          unit="%"
          min={kind === "note" ? 20 : 10}
          max={100}
          value={Math.round((kind === "note" ? style.noteOpacity : style.imageOpacity) * 100)}
          onChange={(value) => applyStyle(kind === "note" ? { noteOpacity: value / 100 } : { imageOpacity: value / 100 })}
        />
      )}
      {!selected && kind === "image" && (
        <Button variant="outline" onClick={onChooseImage} className={WRAPS}>
          <ImagePlus aria-hidden="true" />
          {hasImage ? "Choose a different image" : "Choose an image"}
        </Button>
      )}
      {!selected && kind === "signature" && (
        <Button variant="outline" onClick={onSignature} className={WRAPS}>
          <PenLine aria-hidden="true" />
          {hasSignature ? "Change signature" : "Create a signature"}
        </Button>
      )}
      {canInsert && (
        <Button variant="outline" onClick={onInsert}>
          <Plus aria-hidden="true" />
          Add to page
        </Button>
      )}
      <p className="text-muted-foreground">{hint(props, kind)}</p>
    </div>
  );
}

function hint({ editor: { selected }, hasText, hasImage, hasSignature }: ToolOptionsProps, kind: ToolName): string {
  if (selected) {
    if (kind === "note") return "Drag the icon onto a word. Select it to open the card, then drag the card anywhere.";
    if (kind === "text") return "Drag to move. Double-click to change the words.";
    if (isMarkup(kind)) return "Change its colour or delete it.";
    return "Drag to move, or drag a handle to resize.";
  }
  if (kind === "select") return "Select an annotation to move, resize, change or delete it.";
  if (isMarkup(kind)) return hasText ? "Drag across the words." : "This page has no selectable text, so drag a box over the words.";
  if (kind === "text") return "Select a spot on the page and type.";
  if (kind === "note") return "Select a spot on the page to add a note.";
  if (kind === "image") return hasImage ? "Select a spot on the page to add it again." : "A PNG or JPG file.";
  if (kind === "signature") return hasSignature ? "Select a spot on the page to add it again." : "Draw it, type it or use a picture of it.";
  return "Drag on the page to draw.";
}

function TextOptions({ editor: { style, applyStyle } }: { editor: Editor }) {
  const fontId = useId();
  const oneWeight = findFont(style.font).regular === null;
  const bold = style.bold && !oneWeight;
  return (
    <>
      <div className="flex items-end gap-2 md:flex-col md:items-stretch">
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <label htmlFor={fontId} className="text-base font-medium">
            Font
          </label>
          <select id={fontId} value={style.font} onChange={(e) => applyStyle({ font: e.target.value })} className={FIELD}>
            {FONT_GROUPS.map((group) => (
              <optgroup key={group.label} label={group.label}>
                {group.fonts.map(({ name }) => (
                  <option key={name}>{name}</option>
                ))}
              </optgroup>
            ))}
          </select>
        </div>
        <Button
          variant="outline"
          aria-pressed={bold}
          disabled={oneWeight}
          onClick={() => applyStyle({ bold: !style.bold })}
          className={cn("font-bold", bold && "border-primary bg-primary/5")}
        >
          Bold
        </Button>
      </div>
      <RadioPills
        legend="Text size"
        name="annotate-size"
        options={SIZES}
        value={String(style.size) as (typeof SIZES)[number]["value"]}
        onChange={(size) => applyStyle({ size: Number(size) })}
      />
    </>
  );
}
