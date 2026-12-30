"use client";

import { useState } from "react";
import { X } from "lucide-react";
import { DropZone } from "@/components/tool/drop-zone";
import { FileDetails, ThumbnailSlot, countBlocked, type ListedFile } from "@/components/tool/file-list";
import { ErrorMessage, ProgressPanel } from "@/components/tool/status-panels";
import { useThumbnails, type ThumbnailState } from "@/components/tool/use-thumbnails";
import { Button } from "@/components/ui/button";
import { canReencode } from "@/lib/browser/reencode-jpeg";
import { MAX_COMPRESS_BYTES, pickPdfs } from "@/lib/files";
import { formatFileSize } from "@/lib/format";
import { compressOptions, parseTargetMb } from "@/lib/pdf/compress-plan";
import { CompressResults } from "./compress-results";
import { CompressSettings, DEFAULT_SETTINGS, type CompressFormState } from "./compress-settings";
import { useCompressRun } from "./use-compress-run";

/** Thumbnail bitmap width in device pixels: the 64 px slot at up to 3x screen density. */
const THUMBNAIL_WIDTH = 192;

let nextId = 0;

/** Why a file could not be compressed and what to do next. */
function errorText(reason: string): string {
  switch (reason) {
    case "encrypted":
      return "This PDF is protected. Remove its protection with our Remove password tool, then add the new file instead.";
    case "invalid":
      return "This PDF can't be read. It may be damaged. Try another file.";
    case "memory":
    case "worker":
      return "Your browser ran out of memory. Try fewer or smaller files, or use a computer instead of a phone.";
    case "timeout":
      return "This took too long and was stopped. Try a smaller file or another level.";
    case "load":
      return "The tool could not load. Check your connection and try again. Your files stay on your device.";
    default:
      return "Something went wrong. Your files are still here, so you can try again.";
  }
}

export function CompressTool() {
  const [files, setFiles] = useState<ListedFile[]>([]);
  const [settings, setSettings] = useState<CompressFormState>(DEFAULT_SETTINGS);
  const [error, setError] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const thumbnails = useThumbnails(files, THUMBNAIL_WIDTH);
  const run = useCompressRun(setAnnouncement, setError, errorText);
  const { phase } = run;

  const totalSize = files.reduce((sum, f) => sum + f.size, 0);
  const targetMb = parseTargetMb(settings.targetText);
  const targetInvalid = settings.level === "target-size" && targetMb === null;

  function addFiles(selected: File[]) {
    const { fits, error: problem } = pickPdfs(selected, totalSize, MAX_COMPRESS_BYTES, "compress");
    setError(problem);
    if (fits.length === 0) return;
    if (!canReencode()) setSettings((current) => ({ ...current, level: "light" }));
    setFiles((current) => [
      ...current,
      ...fits.map((file) => ({ id: `c${nextId++}`, name: file.name, size: file.size, file })),
    ]);
    setAnnouncement(`${fits.length} ${fits.length === 1 ? "file" : "files"} added.`);
  }

  function removeFile(id: string) {
    setFiles((current) => current.filter((f) => f.id !== id));
    setAnnouncement("File removed.");
  }

  function startOver() {
    run.reset();
    setFiles([]);
    setSettings(DEFAULT_SETTINGS);
    setError(null);
    setAnnouncement("Cleared. Select PDF files to start again.");
  }

  function start() {
    const { level, custom, grayscale, removeMetadata } = settings;
    const options = compressOptions({ level, custom, targetMb: targetMb ?? 0, grayscale, removeMetadata });
    void run.start({ files, options, level });
  }

  function content() {
    if (phase.kind === "compressing") {
      const label = phase.count === 1 ? "Compressing your PDF" : `Compressing file ${phase.index + 1} of ${phase.count}`;
      return <ProgressPanel label={label} percent={phase.percent} onCancel={run.cancel} />;
    }
    if (phase.kind === "done") {
      return (
        <CompressResults
          outcomes={phase.outcomes}
          zip={phase.zip}
          target={settings.level === "target-size" ? settings.targetText.trim() : null}
          errorText={errorText}
          onDownload={run.onDownload}
          onTryAgain={run.editAgain}
          onStartOver={startOver}
        />
      );
    }
    if (files.length === 0) return <DropZone onFiles={addFiles} buttonLabel="Select PDF files" />;

    const blocked = countBlocked(files, thumbnails);
    const problems = blocked.unreadable + blocked.protected;
    return (
      <>
        <ul className="flex flex-col gap-2" aria-label="Selected files">
          {files.map((file) => (
            <FileRow key={file.id} file={file} thumbnail={thumbnails[file.id] ?? { status: "loading" }} onRemove={removeFile} />
          ))}
        </ul>
        <DropZone onFiles={addFiles} buttonLabel="Add more files" compact />
        <CompressSettings
          value={settings}
          onChange={(change) => setSettings((current) => ({ ...current, ...change }))}
          canChangeImages={canReencode()}
          targetInvalid={targetInvalid}
        />
        <div className="flex flex-col items-center gap-2 sm:flex-row sm:justify-between">
          <p className={problems > 0 ? "text-sm text-destructive" : "text-sm text-muted-foreground"}>
            {problems > 0
              ? `${problems === 1 ? "1 file" : `${problems} files`} can't be compressed. Remove ${problems === 1 ? "it" : "them"} to continue.`
              : `${files.length} ${files.length === 1 ? "file" : "files"}, ${formatFileSize(totalSize)} in total`}
          </p>
          <div className="flex w-full gap-2 sm:w-auto">
            <Button variant="ghost" onClick={startOver}>
              Clear all
            </Button>
            <Button size="lg" className="flex-1 sm:flex-none" disabled={problems > 0 || targetInvalid} onClick={start}>
              {files.length === 1 ? "Compress PDF" : "Compress PDFs"}
            </Button>
          </div>
        </div>
      </>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {error && <ErrorMessage onDismiss={() => setError(null)}>{error}</ErrorMessage>}
      {content()}
      {/* Screen-reader announcements for file changes, progress and results. */}
      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>
    </div>
  );
}

interface FileRowProps {
  file: ListedFile;
  thumbnail: ThumbnailState;
  onRemove: (id: string) => void;
}

function FileRow({ file, thumbnail, onRemove }: FileRowProps) {
  return (
    <li className="flex items-center gap-3 rounded-lg border bg-card p-2 pr-3">
      <ThumbnailSlot name={file.name} thumbnail={thumbnail} />
      <div className="min-w-0 flex-1">
        {/* File names are untrusted: rendered as plain text only. */}
        <p className="truncate text-sm font-medium" title={file.name}>
          {file.name}
        </p>
        <FileDetails file={file.file} thumbnail={thumbnail} />
      </div>
      <Button
        variant="ghost"
        size="icon"
        className="text-muted-foreground hover:text-destructive"
        aria-label={`Remove ${file.name}`}
        onClick={() => onRemove(file.id)}
      >
        <X className="size-5" aria-hidden="true" />
      </Button>
    </li>
  );
}
