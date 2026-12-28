"use client";

import { useEffect, useId, useRef, useState, type PointerEvent } from "react";
import { ColorField, FIELD } from "@/components/tool/color-field";
import { RadioPills } from "@/components/tool/radio-pills";
import { ErrorMessage } from "@/components/tool/status-panels";
import { Button } from "@/components/ui/button";
import { findFont } from "@/components/watermark/fonts";
import { drawStrokes } from "@/lib/browser/annotation-pictures";
import { drawTextMark, loadMarkFont, readImageMark, type MarkPicture } from "@/lib/browser/watermark-image";
import { imageFileError } from "@/lib/files";
import type { Point } from "@/lib/pdf/page-geometry";
import { strokePath } from "./item-art";
import { INK_COLORS } from "./tools";

type Way = "draw" | "type" | "image";

const WAYS: readonly { value: Way; label: string }[] = [
  { value: "draw", label: "Draw" },
  { value: "type", label: "Type" },
  { value: "image", label: "Image" },
];

const HANDWRITING = ["Caveat", "Dancing Script", "Pacifico"] as const;
type Handwriting = (typeof HANDWRITING)[number];

const PAD = { width: 480, height: 180 };
const PEN = 3;
/** Longest side of a typed signature's picture. */
const TYPED_SIDE = 1200;

interface SignatureDialogProps {
  /** Receives the finished signature. It is kept in memory only. */
  onUse: (picture: MarkPicture) => void;
  onClose: () => void;
}

export function SignatureDialog({ onUse, onClose }: SignatureDialogProps) {
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [way, setWay] = useState<Way>("draw");
  const [strokes, setStrokes] = useState<readonly (readonly Point[])[]>([]);
  const [name, setName] = useState("");
  const [font, setFont] = useState<Handwriting>("Dancing Script");
  const [color, setColor] = useState(INK_COLORS[0].value);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // The modal state keeps the focus inside and makes Escape close it.
    const node = dialog.current;
    node?.showModal();
    return () => node?.close();
  }, []);

  const ready = way === "draw" ? strokes.length > 0 : name.trim() !== "";

  async function finish(make: () => Promise<MarkPicture>, problem: string) {
    try {
      onUse(await make());
    } catch {
      setError(problem);
    }
  }

  function use() {
    void finish(async () => {
      if (way === "draw") return drawStrokes(strokes, color, PEN);
      const { family, weight } = findFont(font);
      const look = { text: name.trim(), family, weight, color };
      await loadMarkFont(look);
      return drawTextMark(look, TYPED_SIDE);
    }, "The signature can't be made. Try again.");
  }

  function chooseImage(file: File | undefined) {
    if (!file) return;
    const problem = imageFileError(file);
    setError(problem);
    if (problem) return;
    void finish(
      () => readImageMark(file),
      `${file.name} can't be opened. It may be damaged or too large. Try another PNG or JPG file.`,
    );
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      onClose={(event) => {
        // In development, React runs the effect above twice, so a late close event can arrive after reopening.
        if (!event.currentTarget.open) onClose();
      }}
      className="m-auto max-h-[92dvh] w-[calc(100%-1.5rem)] max-w-xl overflow-auto rounded-xl border bg-background p-4 text-foreground shadow-lg backdrop:bg-foreground/40 md:p-6"
    >
      <div className="flex flex-col gap-4">
        <h2 id={titleId} className="text-lg font-semibold">
          Create a signature
        </h2>
        {error && <ErrorMessage onDismiss={() => setError(null)}>{error}</ErrorMessage>}
        <RadioPills legend="How to sign" name="signature-way" options={WAYS} value={way} onChange={setWay} />
        {way === "draw" && <SignaturePad strokes={strokes} color={color} onChange={setStrokes} />}
        {way === "type" && (
          <TypedSignature name={name} font={font} color={color} onName={setName} onFont={setFont} />
        )}
        {way === "image" ? (
          <label className="flex flex-col gap-1.5 text-base font-medium">
            Picture of your signature
            <input
              type="file"
              accept="image/png,image/jpeg"
              onChange={(e) => {
                chooseImage(e.target.files?.[0]);
                e.target.value = "";
              }}
              className="min-h-11 rounded-md border p-2 text-sm font-normal file:mr-3 file:min-h-7 file:rounded file:border-0 file:bg-secondary file:px-3 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
            />
          </label>
        ) : (
          <ColorField name="signature-color" colors={INK_COLORS} color={color} onChange={setColor} />
        )}
        <p className="text-sm text-muted-foreground">
          Your signature stays on this device and is forgotten when you start over or close this tab. It is a picture, not a
          certificate-based digital signature.
        </p>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          {way !== "image" && (
            <Button onClick={use} disabled={!ready}>
              Use signature
            </Button>
          )}
        </div>
      </div>
    </dialog>
  );
}

interface SignaturePadProps {
  strokes: readonly (readonly Point[])[];
  color: string;
  onChange: (strokes: readonly (readonly Point[])[]) => void;
}

function SignaturePad({ strokes, color, onChange }: SignaturePadProps) {
  const drawing = useRef(false);

  function pointOnPad(event: PointerEvent<SVGSVGElement>): Point {
    const box = event.currentTarget.getBoundingClientRect();
    return {
      x: ((event.clientX - box.left) / box.width) * PAD.width,
      y: ((event.clientY - box.top) / box.height) * PAD.height,
    };
  }

  function stop() {
    drawing.current = false;
  }

  return (
    <div className="flex flex-col gap-2">
      <svg
        data-testid="signature-pad"
        role="img"
        aria-label={strokes.length > 0 ? "Your drawn signature" : "Draw here. To use the keyboard, choose Type."}
        viewBox={`0 0 ${PAD.width} ${PAD.height}`}
        onPointerDown={(event) => {
          if (event.button !== 0 || !event.isPrimary) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          drawing.current = true;
          onChange([...strokes, [pointOnPad(event)]]);
        }}
        onPointerMove={(event) => {
          if (!drawing.current || !event.isPrimary) return;
          onChange([...strokes.slice(0, -1), [...strokes[strokes.length - 1], pointOnPad(event)]]);
        }}
        onPointerUp={stop}
        onPointerCancel={stop}
        className="w-full cursor-crosshair touch-none rounded-md border bg-white"
      >
        <path d={`M24 ${PAD.height - 40}H${PAD.width - 24}`} className="stroke-border" />
        <g fill="none" stroke={color} strokeWidth={PEN} strokeLinecap="round" strokeLinejoin="round">
          {strokes.map((points, i) => (
            <path key={i} d={strokePath(points)} />
          ))}
        </g>
      </svg>
      <Button variant="outline" className="self-start" disabled={strokes.length === 0} onClick={() => onChange([])}>
        Clear drawing
      </Button>
    </div>
  );
}

interface TypedSignatureProps {
  name: string;
  font: Handwriting;
  color: string;
  onName: (name: string) => void;
  onFont: (font: Handwriting) => void;
}

function TypedSignature({ name, font, color, onName, onFont }: TypedSignatureProps) {
  const { family, weight } = findFont(font);
  return (
    <>
      <label className="flex flex-col gap-1.5 text-base font-medium">
        Your name
        <input
          type="text"
          value={name}
          maxLength={80}
          autoComplete="off"
          onChange={(e) => onName(e.target.value)}
          className={`${FIELD} font-normal`}
        />
      </label>
      <RadioPills
        legend="Style"
        name="signature-font"
        options={HANDWRITING.map((value) => ({ value, label: value }))}
        value={font}
        onChange={onFont}
      />
      <p
        aria-hidden="true"
        className="flex h-24 items-center justify-center overflow-hidden rounded-md border bg-white px-4 text-4xl whitespace-nowrap"
        style={{ fontFamily: `${family}, sans-serif`, fontWeight: weight, color }}
      >
        {name}
      </p>
    </>
  );
}
