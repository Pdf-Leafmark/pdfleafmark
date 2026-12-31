"use client";

import { useEffect, useRef, useState } from "react";
import { trackToolEvent } from "@/lib/analytics/track";
import type { ImagesJob, ImagesRunError, PageImage } from "@/lib/browser/page-images-client";
import { imagesZipName } from "@/lib/pdf/image-plan";

export interface FinishedImage extends PageImage {
  url: string;
  previewUrl: string;
}

export interface FinishedImages {
  images: FinishedImage[];
  zip: { name: string; url: string; size: number } | null;
  /** PNG images can be see-through. */
  transparent: boolean;
}

type Phase =
  | { kind: "editing" }
  | { kind: "running"; done: number; total: number }
  | { kind: "done"; result: FinishedImages };

const TOOL = "pdf-to-images";

interface Options {
  /** Pages in the PDF, for analytics. */
  pageCount: number;
  onFail: (reason: string) => void;
  announce: (message: string) => void;
}

const urlsOf = ({ images, zip }: FinishedImages) => [
  ...images.flatMap(({ url, previewUrl }) => [url, previewUrl]),
  ...(zip ? [zip.url] : []),
];

/** Runs one conversion at a time, and keeps its images until the visitor goes on. */
export function useImageRun({ pageCount, onFail, announce }: Options) {
  const [phase, setPhase] = useState<Phase>({ kind: "editing" });
  // Stopping also makes a run that is still loading or finishing never update the UI.
  const current = useRef<AbortController | null>(null);

  useEffect(() => () => current.current?.abort(), []);

  // The images' blob: URLs live exactly as long as the images are shown.
  const result = phase.kind === "done" ? phase.result : null;
  useEffect(() => {
    if (!result) return;
    return () => urlsOf(result).forEach((url) => URL.revokeObjectURL(url));
  }, [result]);

  /** Only the page-count range is sent, never settings, names or sizes. */
  const track = (action: Parameters<typeof trackToolEvent>[1], reason?: string) =>
    trackToolEvent(TOOL, action, { pages: pageCount, ...(reason && { reason }) });

  async function start(file: File, job: ImagesJob) {
    current.current?.abort();
    const controller = new AbortController();
    const { signal } = controller;
    current.current = controller;
    setPhase({ kind: "running", done: 0, total: job.indices.length });
    announce("Making the images.");
    track("started");
    try {
      // Loaded on first use: keeps pdf.js out of the initial page load.
      const client = await import("@/lib/browser/page-images-client").catch(() => {
        throw { reason: "load" };
      });
      if (signal.aborted) return;
      const run = client.runPageImages(file, job, (done) => {
        if (!signal.aborted) setPhase({ kind: "running", done, total: job.indices.length });
      });
      signal.addEventListener("abort", run.cancel);
      const { images, zip } = await run.result;
      if (signal.aborted) return;
      setPhase({
        kind: "done",
        result: {
          images: images.map((image) => ({
            ...image,
            url: URL.createObjectURL(image.blob),
            previewUrl: URL.createObjectURL(image.preview),
          })),
          zip: zip && { name: imagesZipName(file.name), url: URL.createObjectURL(zip), size: zip.size },
          transparent: job.transparent,
        },
      });
      announce(images.length === 1 ? "Done. Your image is ready." : `Done. Your ${images.length} images are ready.`);
      track("completed");
    } catch (error) {
      if (signal.aborted) return;
      const reason = (error as Partial<ImagesRunError>).reason ?? "unknown";
      track("failed", reason);
      setPhase({ kind: "editing" });
      onFail(reason);
    }
  }

  return {
    phase,
    start,
    track,
    cancel: () => {
      track("cancelled");
      current.current?.abort();
      setPhase({ kind: "editing" });
      announce("Cancelled. Your file and settings are still here.");
    },
    /** Goes back to the settings and lets go of the images. */
    reset: () => {
      current.current?.abort();
      setPhase({ kind: "editing" });
    },
  };
}
