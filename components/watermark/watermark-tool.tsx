"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { DropZone } from "@/components/tool/drop-zone";
import { FileCard } from "@/components/tool/file-card";
import { editProblem } from "@/components/tool/open-problem";
import { PageRangeField } from "@/components/tool/page-range-field";
import { RadioPills } from "@/components/tool/radio-pills";
import { SavePanel, useSaveRun } from "@/components/tool/save-run";
import { ErrorMessage } from "@/components/tool/status-panels";
import { usePagePreviews } from "@/components/tool/use-page-previews";
import { Button } from "@/components/ui/button";
import { FULL_SIDE, drawTextMark, loadMarkFont } from "@/lib/browser/watermark-image";
import { MAX_WATERMARK_BYTES, pickOnePdf, watermarkImageError } from "@/lib/files";
import { pageRangeErrorMessage, parsePageRanges, selectedPages } from "@/lib/pdf/page-ranges";
import { pagesByNumber } from "@/lib/pdf/rotate-plan";
import { safeBaseName } from "@/lib/pdf/split-plan";
import { findFont } from "./fonts";
import { useImagePicture, useTextPicture } from "./use-mark-pictures";
import { WatermarkPreview } from "./watermark-preview";
import { DEFAULT_SETTINGS, WatermarkSettings, type MarkSettings } from "./watermark-settings";

/** Preview bitmap width in device pixels: a large page on a high-density screen. */
const PREVIEW_WIDTH = 1000;

type PagePick = "all" | "odd" | "even" | "custom";

const PICKS: readonly { value: PagePick; label: string }[] = [
  { value: "all", label: "All" },
  { value: "odd", label: "Odd" },
  { value: "even", label: "Even" },
  { value: "custom", label: "Custom range" },
];

const NO_PAGES: ReadonlySet<number> = new Set();

const pagesText = (n: number) => `${n} ${n === 1 ? "page" : "pages"}`;

export function WatermarkTool() {
  const [file, setFile] = useState<File | null>(null);
  const [settings, setSettings] = useState<MarkSettings>(DEFAULT_SETTINGS);
  const [pick, setPick] = useState<PagePick>("all");
  const [rangeText, setRangeText] = useState("");
  const [pageIndex, setPageIndex] = useState(0);
  const [error, setError] = useState<ReactNode>(null);
  const [announcement, setAnnouncement] = useState("");
  const save = useSaveRun({ tool: "watermark-pdf", toolName: "watermark", setError, announce: setAnnouncement });
  const { doc, pages, request } = usePagePreviews(file, PREVIEW_WIDTH);

  const { family, weight } = findFont(settings.font);
  const look = { text: settings.text, family, weight, color: settings.color };
  const text = useTextPicture(look);
  const image = useImagePicture();
  const picture = settings.kind === "text" ? text.picture : image.picture;

  const pageCount = doc.status === "ready" ? doc.pageCount : 0;
  const parsed = useMemo(
    () => (pick === "custom" && rangeText.trim() !== "" ? parsePageRanges(rangeText, pageCount) : null),
    [pick, rangeText, pageCount],
  );
  const rangeError = parsed && !parsed.ok ? pageRangeErrorMessage(parsed.error, pageCount) : null;
  const chosen = useMemo(() => {
    if (pick === "custom") return parsed?.ok ? selectedPages(parsed.ranges) : NO_PAGES;
    return pagesByNumber(pick, pageCount);
  }, [pick, parsed, pageCount]);

  const placement = {
    scale: settings.size / 100,
    angle: settings.angle,
    position: settings.position,
  };
  const opacity = settings.opacity / 100;
  const hasMark = settings.kind === "text" ? settings.text.trim() !== "" : image.picture !== null;
  const canSave = hasMark && chosen.size > 0;

  // Only the page being looked at is rendered.
  useEffect(() => {
    if (doc.status === "ready") request(pageIndex);
  }, [doc.status, pageIndex, request]);

  const change = (changes: Partial<MarkSettings>) => setSettings((current) => ({ ...current, ...changes }));

  function clearEditing() {
    setSettings(DEFAULT_SETTINGS);
    setPick("all");
    setRangeText("");
    setPageIndex(0);
    image.clear();
  }

  function selectFile(files: File[]) {
    const picked = pickOnePdf(files, MAX_WATERMARK_BYTES, "marks");
    setError(picked.error);
    if (!picked.file) return;
    clearEditing();
    setFile(picked.file);
    setAnnouncement(`${picked.file.name} opened.`);
  }

  async function selectImage(next: File) {
    const problem = watermarkImageError(next);
    if (problem) {
      setError(problem);
      return;
    }
    const opened = await image.open(next);
    setError(opened ? null : `${next.name} can't be opened. It may be damaged or too large. Try another PNG or JPG file.`);
    if (opened) setAnnouncement(`${next.name} opened as the watermark.`);
  }

  function savePdf() {
    if (!file || !canSave) return;
    const { kind } = settings;
    const imageBlob = image.picture?.blob;
    async function makePng(): Promise<Blob> {
      if (kind === "image" && imageBlob) return imageBlob;
      await loadMarkFont(look);
      return (await drawTextMark(look, FULL_SIDE)).blob;
    }
    void save.start({
      name: `${safeBaseName(file.name)}-watermarked.pdf`,
      pages: pageCount,
      mark: kind,
      load: async () => {
        const { runWatermark } = await import("@/lib/browser/watermark-client");
        const job = { placement, opacity, pages: [...chosen] };
        return (onProgress) => runWatermark(file, makePng, job, onProgress);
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

  function saveHint() {
    if (!hasMark) return settings.kind === "text" ? "Type some text first" : "Choose an image first";
    return chosen.size > 0 ? `${pagesText(chosen.size)} will be marked` : "No pages chosen";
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
      <div className="grid items-start gap-6 md:grid-cols-[20rem_1fr]">
        {/* On phones the preview comes first and stays in view while the settings scroll. */}
        <div className="sticky top-2 z-10 min-w-0 md:order-last">
          <WatermarkPreview
            page={pages[pageIndex]}
            index={pageIndex}
            pageCount={pageCount}
            onPage={setPageIndex}
            marked={chosen.has(pageIndex)}
            picture={picture}
            placement={placement}
            opacity={opacity}
            onMove={(x, y) => change({ position: { kind: "free", x, y } })}
          />
        </div>
        <div className="flex min-w-0 flex-col gap-5">
          <WatermarkSettings
            settings={settings}
            onChange={change}
            imageName={image.name}
            onImage={(next) => void selectImage(next)}
            fontFailed={text.fontFailed}
          />
          <RadioPills legend="Pages" name="watermark-pages" options={PICKS} value={pick} onChange={setPick} />
          {pick === "custom" && <PageRangeField value={rangeText} onChange={setRangeText} error={rangeError} />}
          <div className="flex flex-col gap-2 text-center">
            <Button size="lg" onClick={savePdf} disabled={!canSave}>
              Save PDF
            </Button>
            <p role="status" className="text-sm text-muted-foreground">
              {saveHint()}
            </p>
          </div>
        </div>
      </div>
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
      {/* Screen-reader announcements for opened files, progress and results. */}
      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>
    </div>
  );
}
