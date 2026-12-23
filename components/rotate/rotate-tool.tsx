"use client";

import { useMemo, useRef, useState, type ReactNode } from "react";
import { RotateCcwSquare, RotateCwSquare } from "lucide-react";
import { DropZone } from "@/components/tool/drop-zone";
import { FileCard } from "@/components/tool/file-card";
import { editProblem } from "@/components/tool/open-problem";
import { PageRangeField } from "@/components/tool/page-range-field";
import { RadioPills } from "@/components/tool/radio-pills";
import { SavePanel, useSaveRun } from "@/components/tool/save-run";
import { ErrorMessage } from "@/components/tool/status-panels";
import { usePagePreviews } from "@/components/tool/use-page-previews";
import { Button } from "@/components/ui/button";
import { MAX_ROTATE_BYTES, pickOnePdf } from "@/lib/files";
import { pageRangeErrorMessage, parsePageRanges, selectedPages } from "@/lib/pdf/page-ranges";
import {
  pagesByNumber,
  pagesByShape,
  turnPages,
  turnedCount,
  unturned,
  type PagePick,
  type TurnDirection,
} from "@/lib/pdf/rotate-plan";
import type { Rotation } from "@/lib/pdf/rotation";
import { safeBaseName } from "@/lib/pdf/split-plan";
import { PageTurner } from "./page-turner";

/** Preview bitmap width in device pixels: a ~150 px tile at up to 1.5x, sharp enough for a thumbnail. */
const PREVIEW_WIDTH = 240;

const PICKS: readonly { value: PagePick; label: string }[] = [
  { value: "all", label: "All" },
  { value: "odd", label: "Odd" },
  { value: "even", label: "Even" },
  { value: "portrait", label: "Portrait" },
  { value: "landscape", label: "Landscape" },
  { value: "custom", label: "Custom range" },
];

const NO_PAGES: ReadonlySet<number> = new Set();

const pagesText = (n: number) => `${n} ${n === 1 ? "page" : "pages"}`;

export function RotateTool() {
  const [file, setFile] = useState<File | null>(null);
  // Null means no page has been turned.
  const [turns, setTurns] = useState<Rotation[] | null>(null);
  const [pick, setPick] = useState<PagePick>("all");
  const [rangeText, setRangeText] = useState("");
  // The pages that were portrait or landscape when that was chosen. They stay chosen after a
  // turn changes their shape, so they can be turned again or turned back. Null while reading.
  const [shapePages, setShapePages] = useState<ReadonlySet<number> | null>(null);
  const [error, setError] = useState<ReactNode>(null);
  const [announcement, setAnnouncement] = useState("");
  const save = useSaveRun({ tool: "rotate-pdf", toolName: "rotate", setError, announce: setAnnouncement });
  const { doc, pages, request, readSizes } = usePagePreviews(file, PREVIEW_WIDTH);
  // Bumped by every pick, so page sizes that arrive late never change a newer choice.
  const pickCount = useRef(0);

  const pageCount = doc.status === "ready" ? doc.pageCount : 0;
  const rotations = useMemo(() => turns ?? unturned(pageCount), [turns, pageCount]);
  const turned = turnedCount(rotations);
  const parsed = useMemo(
    () => (pick === "custom" && rangeText.trim() !== "" ? parsePageRanges(rangeText, pageCount) : null),
    [pick, rangeText, pageCount],
  );
  const rangeError = parsed && !parsed.ok ? pageRangeErrorMessage(parsed.error, pageCount) : null;
  const readingShapes = (pick === "portrait" || pick === "landscape") && !shapePages;

  const chosen = useMemo(() => {
    if (pick === "custom") return parsed?.ok ? selectedPages(parsed.ranges) : NO_PAGES;
    if (pick === "portrait" || pick === "landscape") return shapePages ?? NO_PAGES;
    return pagesByNumber(pick, pageCount);
  }, [pick, parsed, shapePages, pageCount]);

  function clearEditing() {
    pickCount.current += 1;
    setTurns(null);
    setPick("all");
    setRangeText("");
    setShapePages(null);
  }

  function selectFile(files: File[]) {
    const picked = pickOnePdf(files, MAX_ROTATE_BYTES, "rotates");
    setError(picked.error);
    if (!picked.file) return;
    clearEditing();
    setFile(picked.file);
    setAnnouncement(`${picked.file.name} opened.`);
  }

  async function choose(next: PagePick) {
    const token = ++pickCount.current;
    setPick(next);
    setShapePages(null);
    if (next !== "portrait" && next !== "landscape") return;
    const sizes = await readSizes();
    if (pickCount.current !== token) return;
    if (!sizes) {
      setPick("all");
      setError("The page sizes in this PDF can't be read. Choose the pages another way.");
      return;
    }
    setShapePages(pagesByShape(next, sizes, rotations));
  }

  function turn(which: ReadonlySet<number>, direction: TurnDirection) {
    // Based on the latest state, because taps can arrive faster than React re-renders.
    setTurns((current) => turnPages(current ?? unturned(pageCount), which, direction));
    const what = which.size === 1 ? `Page ${[...which][0] + 1}` : pagesText(which.size);
    setAnnouncement(`${what} rotated 90° ${direction}.`);
  }

  function reset() {
    setTurns(null);
    setAnnouncement("All pages are back to how they were.");
  }

  function savePdf() {
    if (!file || turned === 0) return;
    void save.start({
      name: `${safeBaseName(file.name)}-rotated.pdf`,
      pages: pageCount,
      load: async () => {
        const { runRotate } = await import("@/lib/browser/rotate-client");
        return (onProgress) => runRotate(file, rotations, onProgress);
      },
    });
  }

  function startOver() {
    save.reset();
    clearEditing();
    setFile(null);
    setError(null);
    setAnnouncement("Cleared. Select a PDF file to start again.");
  }

  function chosenText() {
    if (readingShapes) return "Checking page shapes…";
    if (chosen.size > 0) return `${pagesText(chosen.size)} will turn`;
    return pick === "custom" ? "No pages chosen" : `No ${pick} pages in this PDF`;
  }

  function editor() {
    const problem = editProblem(doc, file);
    if (problem) return <ErrorMessage>{problem}</ErrorMessage>;
    if (doc.status === "loading") {
      return (
        <p className="text-sm text-muted-foreground" role="status">
          Opening the PDF…
        </p>
      );
    }
    return (
      <>
        <RadioPills
          legend="Pages to turn"
          name="rotate-pages"
          options={PICKS}
          value={pick}
          onChange={(next) => void choose(next)}
        />

        {pick === "custom" && <PageRangeField value={rangeText} onChange={setRangeText} error={rangeError} />}

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" onClick={() => turn(chosen, "left")} disabled={chosen.size === 0}>
            <RotateCcwSquare aria-hidden="true" />
            Rotate left
          </Button>
          <Button variant="outline" onClick={() => turn(chosen, "right")} disabled={chosen.size === 0}>
            <RotateCwSquare aria-hidden="true" />
            Rotate right
          </Button>
          <Button variant="ghost" onClick={reset} disabled={turned === 0}>
            Reset
          </Button>
          <p role="status" className="text-sm text-muted-foreground">
            {chosenText()}
          </p>
          <Button size="lg" className="w-full sm:ml-auto sm:w-auto" onClick={savePdf} disabled={turned === 0}>
            Save PDF
          </Button>
        </div>

        <PageTurner
          rotations={rotations}
          pages={pages}
          onVisible={request}
          chosen={chosen}
          onTurn={(index) => turn(new Set([index]), "right")}
        />
      </>
    );
  }

  function content() {
    if (save.phase.kind !== "editing") return <SavePanel save={save} onStartOver={startOver} />;
    if (!file) return <DropZone onFiles={selectFile} buttonLabel="Select a PDF file" multiple={false} />;
    return (
      <>
        <FileCard file={file} pages={doc.status === "ready" && pagesText(pageCount)} onChooseOther={startOver} />
        {editor()}
      </>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {error && <ErrorMessage onDismiss={() => setError(null)}>{error}</ErrorMessage>}
      {content()}
      {/* Screen-reader announcements for turns, progress and results. */}
      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>
    </div>
  );
}
