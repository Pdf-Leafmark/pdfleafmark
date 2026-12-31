"use client";

import type { ReactNode } from "react";
import { DropZone } from "./drop-zone";
import { FileCard } from "./file-card";
import { editProblem } from "./open-problem";
import { SavePanel, type useSaveRun } from "./save-run";
import { ErrorMessage } from "./status-panels";
import type { DocumentState } from "./use-page-previews";

interface SinglePdfToolProps {
  file: File | null;
  doc: DocumentState;
  save: ReturnType<typeof useSaveRun>;
  error: ReactNode;
  setError: (error: ReactNode) => void;
  /** Read out by screen readers: opened files, changes, progress and results. */
  announcement: string;
  onFiles: (files: File[]) => void;
  onStartOver: () => void;
  /** The tool's own controls. Only called once the PDF is open and can be changed. */
  children: () => ReactNode;
}

/** The frame of a tool that changes one PDF: choose a file, edit it, save it, download it. */
export function SinglePdfTool(props: SinglePdfToolProps) {
  const { error, setError, announcement } = props;
  return (
    <div className="flex flex-col gap-4">
      {error && <ErrorMessage onDismiss={() => setError(null)}>{error}</ErrorMessage>}
      <CurrentStep {...props} />
      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>
    </div>
  );
}

function CurrentStep({ file, doc, save, onFiles, onStartOver, children }: SinglePdfToolProps) {
  if (save.phase.kind !== "editing") return <SavePanel save={save} onStartOver={onStartOver} />;
  if (!file) return <DropZone onFiles={onFiles} buttonLabel="Select a PDF file" multiple={false} />;
  const problem = editProblem(doc, file);
  const pages = doc.status === "ready" && `${doc.pageCount} ${doc.pageCount === 1 ? "page" : "pages"}`;
  return (
    <>
      <FileCard file={file} pages={pages} onChooseOther={onStartOver} />
      {problem && <ErrorMessage>{problem}</ErrorMessage>}
      {!problem && doc.status === "loading" && (
        <p className="text-sm text-muted-foreground" role="status">
          Opening the PDF…
        </p>
      )}
      {!problem && doc.status === "ready" && children()}
    </>
  );
}
