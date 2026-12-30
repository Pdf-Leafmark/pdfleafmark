"use client";

import { useState, type ReactNode } from "react";
import { Download } from "lucide-react";
import { Tabs } from "radix-ui";
import { ResultPanel } from "@/components/tool/status-panels";
import { TextResult } from "@/components/tool/text-result";
import { Button } from "@/components/ui/button";
import type { ExtractedPage } from "@/lib/pdf/extract-text";
import { formatFileSize } from "@/lib/format";
import { formatPageRanges } from "@/lib/pdf/page-ranges";

export interface FinishedOcr {
  pages: ExtractedPage[];
  skipped: number[];
  hardToRead: number[];
  /** Null when every page already had text. */
  pdf: { url: string; name: string; size: number; pageCount: number } | null;
}

interface OcrResultProps {
  result: FinishedOcr;
  fileName: string;
  /** Pages in the PDF, for analytics. */
  pageCount: number;
  onDownload: () => void;
  onChangePages: () => void;
  onStartOver: () => void;
  setError: (message: string | null) => void;
  announce: (message: string) => void;
}

const pagesText = (n: number) => `${n} ${n === 1 ? "page" : "pages"}`;
const nameOf = (pages: readonly number[]) => `${pages.length === 1 ? "Page" : "Pages"} ${formatPageRanges(pages)}`;

const TAB =
  "min-h-12 border-b-2 border-transparent px-4 font-medium text-muted-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none data-[state=active]:border-primary data-[state=active]:text-foreground";

/** The searchable PDF and its text, in two tabs. Only the text if there was nothing to add to the PDF. */
export function OcrResult({ result, fileName, pageCount, onDownload, onChangePages, onStartOver, setError, announce }: OcrResultProps) {
  // Kept here, so it stays the same when the text's tab is closed and opened again.
  const [markers, setMarkers] = useState(false);
  const { pages, skipped, hardToRead, pdf } = result;

  const text = (actions?: ReactNode) => (
    <TextResult
      tool="ocr-pdf"
      label="Recognised text"
      pages={pages}
      fileName={fileName}
      pageCount={pageCount}
      markers={markers}
      onMarkers={setMarkers}
      setError={setError}
      announce={announce}
      actions={actions}
    />
  );

  if (!pdf) {
    return (
      <>
        <Note>
          <strong className="font-medium">
            {skipped.length === 1 ? "This page already has text" : "All of these pages already have text"}
          </strong>
          , so there was nothing to recognise and your PDF stays as it is. If the text below is wrong, go back and turn on “Read
          pages that already have text too”.
        </Note>
        {text(
          <Button variant="ghost" onClick={onChangePages}>
            Change pages
          </Button>,
        )}
        <Button variant="link" className="self-center" onClick={onStartOver}>
          Start over
        </Button>
      </>
    );
  }

  return (
    <>
      <Tabs.Root defaultValue="pdf" className="flex flex-col gap-4">
        <Tabs.List aria-label="Result" className="flex border-b">
          <Tabs.Trigger value="pdf" className={TAB}>
            Searchable PDF
          </Tabs.Trigger>
          <Tabs.Trigger value="text" className={TAB}>
            Text
          </Tabs.Trigger>
        </Tabs.List>
        <Tabs.Content value="pdf" className="rounded-xl focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none">
          <ResultPanel
            title="Your searchable PDF is ready"
            detail={`${pagesText(pdf.pageCount)}, ${formatFileSize(pdf.size)}. It looks the same, and now you can search and copy its text.`}
            action={
              <Button size="lg" asChild className="h-auto min-h-12 max-w-full py-2 whitespace-normal">
                <a href={pdf.url} download={pdf.name} onClick={onDownload}>
                  <Download aria-hidden="true" />
                  <span className="min-w-0 break-words">Download {pdf.name}</span>
                </a>
              </Button>
            }
            onStartOver={onStartOver}
          />
        </Tabs.Content>
        <Tabs.Content value="text" tabIndex={-1} className="focus-visible:outline-none">
          {text()}
        </Tabs.Content>
      </Tabs.Root>
      {(skipped.length > 0 || hardToRead.length > 0) && (
        <Note>
          {skipped.length > 0 && `${nameOf(skipped)} already had text, so ${skipped.length === 1 ? "it was" : "they were"} left as ${skipped.length === 1 ? "it was" : "they were"}. `}
          {hardToRead.length > 0 && (
            <>
              <strong className="font-medium">
                {nameOf(hardToRead)} {hardToRead.length === 1 ? "was" : "were"} hard to read
              </strong>
              , so check the text. Choosing the right language or using a sharper scan can help.
            </>
          )}
        </Note>
      )}
    </>
  );
}

function Note({ children }: { children: ReactNode }) {
  return <p className="rounded-lg bg-muted px-4 py-3 text-sm">{children}</p>;
}
