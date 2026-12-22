"use client";

import { FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ThumbnailFailure } from "@/lib/browser/pdf-thumbnail";
import { formatFileSize } from "@/lib/format";

/** The opened file, for tools that take one PDF at a time. */
export function FileCard({
  file,
  pages,
  onChooseOther,
}: {
  file: File;
  /** The page count in words, once known. */
  pages: string | false;
  onChooseOther: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-lg border bg-card p-3">
      <FileText className="size-6 shrink-0 text-muted-foreground" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        {/* File names are untrusted: rendered as plain text only. */}
        <p className="truncate text-sm font-medium" title={file.name}>
          {file.name}
        </p>
        <p className="text-xs text-muted-foreground">
          {formatFileSize(file.size)}
          {pages && ` · ${pages}`}
        </p>
      </div>
      <Button variant="outline" onClick={onChooseOther}>
        Choose a different file
      </Button>
    </div>
  );
}

/**
 * Why a PDF could not be opened and what to do next.
 * @param done What the tool does to files, e.g. "split" in "can't be split yet".
 */
export function openErrorMessage(reason: ThumbnailFailure, done: string): string {
  switch (reason) {
    case "password":
      return `This PDF is password protected. Protected PDFs can't be ${done} yet. Remove the password in a PDF reader, then select the file again.`;
    case "timeout":
      return "Opening this PDF took too long, so it was stopped. The file may be damaged. Try another file.";
    default:
      return "This file can't be read. It may be damaged. Choose a different file.";
  }
}
