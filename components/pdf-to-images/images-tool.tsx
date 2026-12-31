"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { copyProblem } from "@/components/tool/open-problem";
import { PageChooser, usePageChoice } from "@/components/tool/page-chooser";
import { SinglePdfTool } from "@/components/tool/single-pdf-tool";
import { ProgressPanel } from "@/components/tool/status-panels";
import { usePagePreviews } from "@/components/tool/use-page-previews";
import { Button } from "@/components/ui/button";
import { MAX_IMAGES_BYTES, pickOnePdf } from "@/lib/files";
import {
  MAX_PIXELS_COMPUTER,
  MAX_PIXELS_PHONE,
  PRESET_DPI,
  imageNames,
  longImageName,
  longImageSize,
  pageImageSize,
  readResolution,
} from "@/lib/pdf/image-plan";
import type { PageSize } from "@/lib/pdf/rotate-plan";
import { CHECKERED, ImageResults, pixelsText } from "./image-results";
import { DEFAULT_SETTINGS, ImageSettings, type Settings } from "./image-settings";
import { useImageRun } from "./use-image-run";

/** Preview bitmap width in device pixels: a ~130 px tile at up to 2x screen density. */
const PREVIEW_WIDTH = 260;

/** From this many times the largest image on, a conversion takes minutes. About 115 A4 pages at 300 dpi on a computer. */
const MANY_PIXELS = 10;

const pagesText = (n: number) => `${n} ${n === 1 ? "page" : "pages"}`;

/** Phones and tablets, which can't make images as large as computers can. */
const maxPixels = () => (window.matchMedia("(pointer: coarse)").matches ? MAX_PIXELS_PHONE : MAX_PIXELS_COMPUTER);

/** What went wrong and what to do next. */
function failureMessage(reason: string): string {
  switch (reason) {
    case "load":
      return "The image tool could not load. Check your connection and reload the page. Your file stays on your device.";
    case "invalid":
      return "One of these pages can't be turned into an image. The file may be damaged. Try other pages or another file.";
    case "memory":
      return "Your browser ran out of memory while making the images. Try fewer pages or a lower resolution, or use a computer instead of a phone.";
    case "timeout":
      return "Making the images took too long and was stopped. Try fewer pages or a lower resolution.";
    default:
      return "Something went wrong while making the images. Your file is still here, so you can try again.";
  }
}

/** What the settings lead to for the chosen pages. */
function planImages(settings: Settings, sizes: readonly PageSize[], firstPage: number) {
  const resolution = readResolution(settings);
  if (!resolution || sizes.length === 0) return { resolution, size: null, warning: null, blocked: false };
  const limit = maxPixels();
  if (settings.layout === "long") {
    const { width, height, fits } = longImageSize(sizes, resolution, limit);
    const blocked = fits < sizes.length;
    const advice =
      fits === 0
        ? "These pages are too large for one long image. Choose a lower resolution."
        : `One long image can hold the first ${pagesText(fits)} at this resolution. Choose fewer pages or a lower resolution.`;
    return { resolution, size: `One image: ${pixelsText(width, height)}`, warning: blocked ? advice : null, blocked };
  }
  const images = sizes.map((size) => pageImageSize(size, resolution, limit));
  const reduced = images.filter((image) => image.reduced).length;
  const total = images.reduce((sum, { width, height }) => sum + width * height, 0);
  const [first] = images;
  const dpi = settings.preset === "custom" || first.reduced ? "" : ` · ${PRESET_DPI[settings.preset]} DPI`;
  let warning: string | null = null;
  if (reduced === 1) warning = "1 page would be too large for this device, so its image is made smaller to fit.";
  else if (reduced > 1) warning = `${reduced} pages would be too large for this device, so their images are made smaller to fit.`;
  else if (total > limit * MANY_PIXELS) warning = "These are a lot of large images, so this can take several minutes. Keep this tab open.";
  return { resolution, size: `Page ${firstPage + 1}: ${pixelsText(first.width, first.height)}${dpi}`, warning, blocked: false };
}

export function ImagesTool() {
  const [file, setFile] = useState<File | null>(null);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [sizes, setSizes] = useState<readonly (PageSize | null)[]>([]);
  const [error, setError] = useState<ReactNode>(null);
  const [announcement, setAnnouncement] = useState("");
  const { doc, pages, request, readSizes } = usePagePreviews(file, PREVIEW_WIDTH);
  const pageCount = doc.status === "ready" ? doc.pageCount : 0;
  const choice = usePageChoice(pageCount, setAnnouncement, "All pages will be converted.");
  const run = useImageRun({ pageCount, onFail: (reason) => setError(failureMessage(reason)), announce: setAnnouncement });

  const { selection } = choice;
  // Without a choice every page is converted. Each page is used once, in the order of the document.
  const chosen = useMemo(
    () => (selection.size > 0 ? [...selection].sort((a, b) => a - b) : Array.from({ length: pageCount }, (_, i) => i)),
    [selection, pageCount],
  );

  useEffect(() => {
    if (doc.status !== "ready") return;
    let stale = false;
    void readSizes().then((found) => {
      if (!stale && found) setSizes(found);
    });
    return () => {
      stale = true;
      setSizes([]);
    };
  }, [doc.status, readSizes]);

  const plan = useMemo(
    () => planImages(settings, chosen.flatMap((index) => sizes[index] ?? []), chosen[0] ?? 0),
    [settings, chosen, sizes],
  );
  const { format, layout, grey } = settings;
  const long = layout === "long";
  const transparent = format === "png" && settings.transparent;
  const ready = sizes.length > 0 && plan.resolution !== null && !choice.error && !plan.blocked;

  function selectFile(files: File[]) {
    const picked = pickOnePdf(files, MAX_IMAGES_BYTES, "converts");
    setError(picked.error);
    if (!picked.file) return;
    setFile(picked.file);
    setAnnouncement(`${picked.file.name} opened.`);
  }

  function convert() {
    if (!file || !ready || !plan.resolution) return;
    setError(null);
    void run.start(file, {
      indices: chosen,
      names: long ? [longImageName(file.name, format)] : imageNames(file.name, chosen, pageCount, format),
      long,
      format,
      quality: settings.quality,
      resolution: plan.resolution,
      grey,
      transparent,
      maxPixels: maxPixels(),
    });
  }

  function changeSettings() {
    run.reset();
    setError(null);
    setAnnouncement("Back to the settings.");
  }

  function startOver() {
    run.reset();
    setFile(null);
    choice.change("");
    setSettings(DEFAULT_SETTINGS);
    setError(null);
    setAnnouncement("Cleared. Select a PDF file to start again.");
  }

  function outcome(): string {
    if (choice.error) return "Fix the pages first";
    if (!plan.resolution) return "Fix the resolution first";
    if (plan.blocked) return "Too large for one image";
    if (long) return `${pagesText(chosen.length)} in 1 image`;
    return chosen.length === 1 ? "Makes 1 image" : `Makes ${chosen.length} images, also as one ZIP`;
  }

  function editor() {
    return (
      <div className="grid items-start gap-6 md:grid-cols-[20rem_minmax(0,1fr)] lg:grid-cols-[22.5rem_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-4">
          <ImageSettings
            settings={settings}
            onChange={(changes) => setSettings((now) => ({ ...now, ...changes }))}
            size={choice.error ? null : plan.size}
            invalid={plan.resolution === null}
          />
          {!choice.error && plan.warning && (
            <p role="status" className="rounded-lg bg-muted px-4 py-3 text-sm">
              {plan.warning}
            </p>
          )}
          <div className="flex flex-col gap-1.5 text-center">
            <Button size="lg" onClick={convert} disabled={!ready}>
              Convert to {format.toUpperCase()}
            </Button>
            <p role="status" className="text-sm text-muted-foreground">
              {outcome()}
            </p>
          </div>
        </div>
        <div className="flex min-w-0 flex-col gap-4">
          <PageChooser
            choice={choice}
            pageCount={pageCount}
            pages={pages}
            onVisible={request}
            gridClassName="md:grid-cols-3 lg:grid-cols-4"
            // The previews have white paper, which this blending leaves out.
            pictureClassName={`${grey ? "grayscale" : ""} ${transparent ? `${CHECKERED} [&_img]:bg-transparent [&_img]:mix-blend-multiply` : ""}`}
          />
        </div>
      </div>
    );
  }

  function step(): ReactNode {
    const { phase } = run;
    if (phase.kind === "running") {
      const { done, total } = phase;
      const label = long ? `Adding page ${Math.min(done + 1, total)} of ${total}` : `Making image ${Math.min(done + 1, total)} of ${total}`;
      return <ProgressPanel label={label} percent={(done / total) * 100} onCancel={run.cancel} />;
    }
    if (phase.kind !== "done" || !file) return null;
    return (
      <ImageResults
        result={phase.result}
        fileName={file.name}
        onDownload={() => run.track("downloaded")}
        onCopied={() => {
          setError(null);
          setAnnouncement("Image copied.");
          run.track("copied");
        }}
        onCopyFailed={() => setError("Your browser didn't allow copying the image. Download it instead.")}
        onChangeSettings={changeSettings}
        onStartOver={startOver}
      />
    );
  }

  return (
    <SinglePdfTool
      {...{ file, doc, error, setError, announcement }}
      step={step()}
      findProblem={copyProblem}
      onFiles={selectFile}
      onStartOver={startOver}
    >
      {editor}
    </SinglePdfTool>
  );
}
