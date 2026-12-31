"use client";

import { useMemo, useState, type ReactNode } from "react";
import { FIELD } from "@/components/tool/color-field";
import { DropZone } from "@/components/tool/drop-zone";
import { SavePanel, useSaveRun } from "@/components/tool/save-run";
import { ErrorMessage } from "@/components/tool/status-panels";
import { Button } from "@/components/ui/button";
import { trackToolEvent } from "@/lib/analytics/track";
import { canReencode } from "@/lib/browser/reencode-jpeg";
import { pickImages } from "@/lib/files";
import { formatFileSize } from "@/lib/format";
import {
  ZIP_NAME,
  onePdfName,
  parsePerPage,
  planPages,
  separatePdfNames,
  type Crop,
  type SortOrder,
} from "@/lib/pdf/images-to-pdf-plan";
import { normaliseRotation } from "@/lib/pdf/rotation";
import { cn } from "@/lib/utils";
import { CropDialog } from "./crop-dialog";
import { ImageSorter } from "./image-sorter";
import { PageSample } from "./page-sample";
import { DEFAULT_SETTINGS, PageSettings, type Settings } from "./page-settings";
import { isReady, useImages, type FailedImage } from "./use-images";

const TOOL = "images-to-pdf";

const count = (n: number, thing: string) => `${n} ${thing}${n === 1 ? "" : "s"}`;

const SORT_ORDERS: readonly { value: SortOrder; label: string }[] = [
  { value: "name-up", label: "Name, A to Z" },
  { value: "name-down", label: "Name, Z to A" },
  { value: "date-up", label: "Date, oldest first" },
  { value: "date-down", label: "Date, newest first" },
];

const FAILURE_TEXT: Record<FailedImage["reason"], (names: string, one: boolean) => string> = {
  heic: (names, one) =>
    `${names} can't be opened, because this browser doesn't support HEIC photos. Open this page in Safari, or save the ${one ? "photo as JPG" : "photos as JPG"} first.`,
  large: (names, one) => `${names} ${one ? "has" : "have"} more than 100 million pixels, too many for a browser tab. Make ${one ? "it" : "them"} smaller first.`,
  invalid: (names, one) => `${names} can't be read. ${one ? "It" : "They"} may be damaged. Try another file.`,
  load: () => "The tool could not load. Check your connection and reload the page. Your images stay on your device.",
};

/** What went wrong with new images, and what to do next. */
function failedMessage(failed: readonly FailedImage[], added: number): string {
  const reasons = [...new Set(failed.map(({ reason }) => reason))];
  const messages = reasons.map((reason) => {
    const names = failed.filter((image) => image.reason === reason).map(({ name }) => name);
    return FAILURE_TEXT[reason](names.join(", "), names.length === 1);
  });
  return [...messages, ...(added > 0 ? ["Your other images were added."] : [])].join(" ");
}

function runErrorMessage(reason: string | undefined): string {
  switch (reason) {
    case "memory":
    case "worker":
      return "Your browser ran out of memory. Try fewer images or Smaller file, or use a computer instead of a phone.";
    case "timeout":
      return "This took too long and was stopped. Try fewer images at a time.";
    default:
      return "Something went wrong while making the PDF. Your images are still here, so you can try again.";
  }
}

export function ImagesToPdfTool() {
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [sorted, setSorted] = useState<SortOrder | "">("");
  const [cropping, setCropping] = useState<string | null>(null);
  const [error, setError] = useState<ReactNode>(null);
  const [announcement, setAnnouncement] = useState("");

  const list = useImages((failed, added) => {
    const message = failedMessage(failed, added);
    setError(message);
    // Only how many HEIC photos this browser could not open, never their names.
    const heic = failed.filter(({ reason }) => reason === "heic").length;
    if (heic > 0) trackToolEvent(TOOL, "failed", { files: heic, reason: "heic-unsupported" });
  });
  const { images } = list;
  const ready = useMemo(() => images.filter(isReady), [images]);
  const allReady = ready.length === images.length;
  const pages = useMemo(() => planPages(ready, settings), [ready, settings]);
  const validCount = parsePerPage(settings.perPageText) !== null;
  // A ZIP with a single PDF would only be in the way.
  const separate = settings.output === "separate" && pages.length > 1;
  const result = separate ? "PDFs" : "PDF";

  const save = useSaveRun({
    tool: TOOL,
    toolName: TOOL.replaceAll("-", " "),
    setError,
    announce: setAnnouncement,
    wording: {
      started: `Making your ${result}.`,
      progress: (percent) => {
        const at = Math.floor((percent / 100) * (images.length + 1)) + 1;
        return at > images.length ? `Saving your ${result}` : `Adding image ${at} of ${images.length}`;
      },
      done: separate ? "Your PDFs are ready" : "Your PDF is ready",
      detail: (pageCount, size) =>
        `${count(images.length, "image")}, ${count(pageCount, separate ? "PDF" : "page")}, ${formatFileSize(size)}. Hidden photo details, such as location, were left out.`,
      back: "Change settings",
      failed: `Your ${result} could not be made.`,
      cancelled: "Cancelled. Your images and settings are still here.",
      error: runErrorMessage,
    },
    onFailure: (reason, { imageIndex }) => {
      const name = imageIndex === undefined ? undefined : images[imageIndex]?.file.name;
      if (reason !== "invalid" || !name) return false;
      const message = `${name} can't be added to a PDF in this browser. Remove it, or save it as JPG or PNG first, then try again.`;
      setError(message);
      setAnnouncement(message);
      return true;
    },
  });

  function addFiles(files: File[]) {
    const picked = pickImages(files, images.map(({ file }) => file));
    setError(picked.error);
    if (picked.fits.length === 0) return;
    list.add(picked.fits);
    setSorted("");
    setAnnouncement(`${count(picked.fits.length, "image")} added.`);
  }

  function moveImage(from: number, to: number) {
    const name = images[from]?.file.name;
    if (!name || to < 0 || to >= images.length) return;
    list.move(from, to);
    setSorted("");
    setAnnouncement(`${name} moved to position ${to + 1} of ${images.length}.`);
  }

  function rotate(id: string) {
    const image = ready.find((one) => one.id === id);
    if (!image) return;
    list.change(id, { rotation: normaliseRotation(image.rotation + 90) });
    setAnnouncement(`${image.file.name} rotated.`);
  }

  function applyCrop(id: string, crop: Crop | null) {
    list.change(id, { crop });
    setCropping(null);
    setAnnouncement(crop ? "Image cropped." : "The whole image is used.");
  }

  function startOver() {
    save.reset();
    list.clear();
    setSettings(DEFAULT_SETTINGS);
    setSorted("");
    setError(null);
    setAnnouncement("Cleared. Select images to start again.");
  }

  function create() {
    const names = images.map(({ file }) => file.name);
    void save.start({
      name: separate ? ZIP_NAME : onePdfName(names),
      files: images.length,
      load: async () => {
        const { runImagesToPdf } = await import("@/lib/browser/images-to-pdf-client");
        const { size, orientation, margin, perPage } = settings;
        const job = {
          images: ready,
          layout: { size, orientation, margin, perPage },
          small: settings.quality === "small",
          names: separate ? separatePdfNames(names, perPage) : null,
        };
        return (onProgress) => runImagesToPdf(job, onProgress);
      },
    });
  }

  function editor() {
    const cropped = ready.find(({ id }) => id === cropping);
    const outcome = `${count(images.length, "image")}, ${count(pages.length, "page")}${separate ? `, ${pages.length} PDFs` : ""}`;
    return (
      <div className="grid items-start gap-6 md:grid-cols-[20rem_minmax(0,1fr)] lg:grid-cols-[22.5rem_minmax(0,1fr)]">
        {/* On phones the images come first. */}
        <div className="flex min-w-0 flex-col gap-3 md:order-last">
          <div className="flex items-center gap-2">
            <p className="flex-1 text-sm text-muted-foreground">{count(images.length, "image")}</p>
            <select
              aria-label="Sort images"
              value={sorted}
              onChange={(e) => {
                const order = e.target.value as SortOrder;
                list.sort(order);
                setSorted(order);
                setAnnouncement("Images sorted.");
              }}
              className={cn(FIELD, "w-auto text-sm")}
            >
              <option value="" disabled>
                Sort by…
              </option>
              {SORT_ORDERS.map(({ value, label }) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            <Button variant="ghost" className="px-3" onClick={startOver}>
              Clear all
            </Button>
          </div>
          <ImageSorter
            images={images}
            onMove={moveImage}
            onRotate={rotate}
            onCrop={setCropping}
            onRemove={(id) => {
              list.remove(id);
              setAnnouncement("Image removed.");
            }}
          />
          <DropZone onFiles={addFiles} buttonLabel="Add more images" kind="images" accept="image/*" compact />
        </div>
        <div className="flex min-w-0 flex-col gap-4">
          <PageSettings
            settings={settings}
            onChange={(changes) => setSettings((now) => ({ ...now, ...changes }))}
            canShrink={canReencode()}
          >
            <PageSample pages={pages} images={ready} />
          </PageSettings>
          <div className="flex flex-col gap-1.5 text-center">
            <Button size="lg" onClick={create} disabled={!allReady || !validCount}>
              Create {result}
            </Button>
            <p role="status" className="text-sm text-muted-foreground">
              {allReady ? outcome : `Opening image ${ready.length + 1} of ${images.length}`}
            </p>
          </div>
        </div>
        {cropped && (
          <CropDialog image={cropped} onApply={(crop) => applyCrop(cropped.id, crop)} onClose={() => setCropping(null)} />
        )}
      </div>
    );
  }

  function step() {
    if (save.phase.kind !== "editing") return <SavePanel save={save} onStartOver={startOver} />;
    if (images.length > 0) return editor();
    return (
      <DropZone
        onFiles={addFiles}
        buttonLabel="Select images"
        kind="images"
        accept="image/*"
        note="JPG, PNG, WebP, GIF, BMP or AVIF. HEIC photos work in Safari."
      />
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {error && <ErrorMessage onDismiss={() => setError(null)}>{error}</ErrorMessage>}
      {step()}
      {/* Screen-reader announcements for changes, progress and results. */}
      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>
    </div>
  );
}
