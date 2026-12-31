"use client";

import { useState } from "react";
import { CircleCheck, Copy, Download, FolderArchive } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatFileSize } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { FinishedImage, FinishedImages } from "./use-image-run";

/** Squares that show where a picture is see-through. */
export const CHECKERED = "bg-[repeating-conic-gradient(#ddd_0_25%,#fff_0_50%)] bg-[length:14px_14px]";

export const pixelsText = (width: number, height: number) =>
  `${width.toLocaleString("en")} × ${height.toLocaleString("en")} px`;

interface ImageResultsProps {
  result: FinishedImages;
  /** Name of the PDF. Untrusted: rendered as plain text only. */
  fileName: string;
  onDownload: () => void;
  onCopied: () => void;
  onCopyFailed: () => void;
  onChangeSettings: () => void;
  onStartOver: () => void;
}

export function ImageResults({
  result: { images, zip, transparent },
  fileName,
  onDownload,
  onCopied,
  onCopyFailed,
  onChangeSettings,
  onStartOver,
}: ImageResultsProps) {
  const [copied, setCopied] = useState<string | null>(null);
  const only = images.length === 1 ? images[0] : null;

  async function copy({ name, blob }: FinishedImage) {
    try {
      const { copyImage } = await import("@/lib/browser/page-images-client");
      await copyImage(blob);
    } catch {
      setCopied(null);
      onCopyFailed();
      return;
    }
    setCopied(name);
    onCopied();
  }

  const copyLabel = (image: FinishedImage) => (copied === image.name ? "Copied" : "Copy");

  return (
    <div className="flex flex-col items-center gap-4 rounded-xl border bg-card px-4 py-10 text-center sm:px-6">
      <CircleCheck className="size-10 text-success" aria-hidden="true" />
      <div className="max-w-full">
        <h2 className="text-lg font-semibold">{only ? "Your image is ready" : `Your ${images.length} images are ready`}</h2>
        <p className="mt-1 text-sm wrap-anywhere text-muted-foreground">
          {only ? `${pixelsText(only.width, only.height)}, ${formatFileSize(only.blob.size)}` : `From ${fileName}.`}
        </p>
      </div>
      {only && (
        <>
          {/* A long image scrolls, so it must be reachable with the keyboard. */}
          <div
            role="region"
            aria-label="Image preview"
            tabIndex={0}
            className="max-h-80 w-48 overflow-y-auto rounded-md border focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
          >
            <Picture image={only} transparent={transparent} className="w-full" />
          </div>
          <div className="flex max-w-full flex-wrap justify-center gap-2">
            <Button size="lg" asChild className="h-auto min-h-12 max-w-full whitespace-normal">
              <a href={only.url} download={only.name} onClick={onDownload}>
                <Download aria-hidden="true" />
                <span className="min-w-0 break-words">Download {only.name}</span>
              </a>
            </Button>
            <Button size="lg" variant="outline" onClick={() => copy(only)}>
              <Copy aria-hidden="true" />
              {copyLabel(only)}
            </Button>
          </div>
        </>
      )}
      {zip && (
        <Button size="lg" asChild>
          <a href={zip.url} download={zip.name} onClick={onDownload}>
            <FolderArchive aria-hidden="true" />
            Download all as ZIP ({formatFileSize(zip.size)})
          </a>
        </Button>
      )}
      {!only && (
        <ul aria-label="Images" className="max-h-112 w-full max-w-2xl divide-y overflow-y-auto rounded-lg border text-left">
          {images.map((image) => (
            <li key={image.name} className="flex flex-wrap items-center gap-3 px-3 py-2">
              <div className="flex h-14.5 w-11 shrink-0 items-center justify-center overflow-hidden rounded border bg-muted">
                <Picture image={image} transparent={transparent} className="max-h-full max-w-full" />
              </div>
              <div className="min-w-0 flex-1 basis-40">
                <p className="truncate text-sm font-medium" title={image.name}>
                  {image.name}
                </p>
                <p className="text-xs text-muted-foreground">
                  {pixelsText(image.width, image.height)}, {formatFileSize(image.blob.size)}
                </p>
              </div>
              <div className="flex w-full gap-2 sm:w-auto">
                <Button
                  variant="outline"
                  className="flex-1 sm:flex-none"
                  onClick={() => copy(image)}
                  aria-label={`${copyLabel(image)} ${image.name}`}
                >
                  <Copy aria-hidden="true" />
                  {copyLabel(image)}
                </Button>
                <Button variant="outline" className="flex-1 sm:flex-none" asChild>
                  <a href={image.url} download={image.name} onClick={onDownload} aria-label={`Download ${image.name}`}>
                    <Download aria-hidden="true" />
                    Download
                  </a>
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap justify-center gap-2">
        <Button variant="outline" onClick={onChangeSettings}>
          Change settings
        </Button>
        <Button variant="link" onClick={onStartOver}>
          Start over
        </Button>
      </div>
    </div>
  );
}

function Picture({ image, transparent, className }: { image: FinishedImage; transparent: boolean; className: string }) {
  return (
    // A plain <img>: the source is a local blob: URL, which next/image cannot optimise anyway.
    // eslint-disable-next-line @next/next/no-img-element
    <img src={image.previewUrl} alt="" className={cn(className, transparent && CHECKERED)} />
  );
}
