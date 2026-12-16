"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Copy, Download, FileText, Plus, RotateCwSquare, SquareCheckBig, Trash2, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropZone } from "@/components/tool/drop-zone";
import { ErrorMessage, ProgressPanel, ResultPanel } from "@/components/tool/status-panels";
import { usePagePreviews } from "@/components/tool/use-page-previews";
import { trackToolEvent } from "@/lib/analytics/track";
import { formatFileSize } from "@/lib/format";
import { MAX_ORGANIZE_BYTES, partitionPdfFiles } from "@/lib/files";
import {
  canRemove,
  duplicateItems,
  initialItems,
  insertBlank,
  isUnchanged,
  moveItems,
  pushHistory,
  removeItems,
  rotateItems,
  toOrganizePages,
  type OrganizeItem,
} from "@/lib/pdf/organize-plan";
import { safeBaseName } from "@/lib/pdf/split-plan";
import type { OrganizeRun, OrganizeRunError } from "@/lib/browser/organize-client";
import { PageSorter, capitalize, itemName, type EditMode } from "./page-sorter";

type Phase =
  | { kind: "editing" }
  | { kind: "saving"; percent: number }
  | { kind: "done"; name: string; url: string; size: number; pageCount: number };

/** The edited page list and the lists before it, for Undo. Null means "the original pages". */
interface Edits {
  items: OrganizeItem[];
  past: OrganizeItem[][];
}

/** Preview bitmap width in device pixels: a ~150 px tile at up to 1.5x, sharp enough for a thumbnail. */
const PREVIEW_WIDTH = 240;

/** Error text for a failed save: what happened and what to do next. */
function saveErrorMessage(error: OrganizeRunError): string {
  switch (error.reason) {
    case "encrypted":
      return "This PDF is protected with a password or permissions, so it can't be changed. Remove the protection in a PDF reader, then select the file again.";
    case "invalid":
      return "This PDF can't be read. It may be damaged. Try another file.";
    case "memory":
    case "worker":
      return "Your browser ran out of memory while saving. Try a smaller file, or use a computer instead of a phone.";
    case "timeout":
      return "Saving took too long and was stopped. The file may be damaged. Try another file.";
    default:
      return "Something went wrong while saving. Your file and changes are still here, so you can try again.";
  }
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const pagesText = (n: number) => plural(n, "page", "pages");

export function OrganizeTool() {
  const [file, setFile] = useState<File | null>(null);
  const [edits, setEdits] = useState<Edits | null>(null);
  const [mode, setMode] = useState<EditMode>("single");
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set());
  const [phase, setPhase] = useState<Phase>({ kind: "editing" });
  const [error, setError] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const run = useRef<OrganizeRun | null>(null);
  // Bumped by every save, cancel and start over, so a stale save never updates the UI.
  const generation = useRef(0);
  const lastId = useRef(0);
  const newId = useCallback(() => `n${++lastId.current}`, []);
  const { doc, pages, request } = usePagePreviews(file, PREVIEW_WIDTH);

  // Stop a running save if the user leaves the page.
  useEffect(() => () => run.current?.cancel(), []);

  // The result's blob: URL lives exactly as long as the result is shown.
  const resultUrl = phase.kind === "done" ? phase.url : null;
  useEffect(() => {
    if (!resultUrl) return;
    return () => URL.revokeObjectURL(resultUrl);
  }, [resultUrl]);

  const pageCount = doc.status === "ready" ? doc.pageCount : 0;
  const original = useMemo(() => initialItems(pageCount), [pageCount]);
  const items = edits?.items ?? original;
  const past = edits?.past ?? [];
  const unchanged = isUnchanged(items, pageCount);

  // Only ids still in the list count as selected (Undo or Delete can remove selected pages).
  const selection = useMemo(
    () => new Set(items.filter((item) => selected.has(item.id)).map((item) => item.id)),
    [items, selected],
  );

  // Taps can arrive faster than React re-renders, so toggles read the latest selection from here.
  const latestSelection = useRef(selection);
  useEffect(() => {
    latestSelection.current = selection;
  }, [selection]);

  /** Records a new page list (undoable) and announces what changed. */
  function apply(next: OrganizeItem[], message: string) {
    setEdits({ items: next, past: pushHistory(past, items) });
    setAnnouncement(message);
  }

  function clearEditing() {
    setEdits(null);
    setMode("single");
    setSelected(new Set());
  }

  function selectFile(chosenFiles: File[]) {
    const { pdfs, rejected } = partitionPdfFiles(chosenFiles);
    const chosen = pdfs[0];
    if (!chosen) {
      setError(
        `${rejected.map((f) => f.name).join(", ")} ${rejected.length === 1 ? "is" : "are"} not a PDF. Choose a file that ends in .pdf.`,
      );
      return;
    }
    if (chosen.size > MAX_ORGANIZE_BYTES) {
      setError(
        `${chosen.name} is over ${formatFileSize(MAX_ORGANIZE_BYTES)}, the largest file this tool can open in a browser tab. Try a smaller file.`,
      );
      return;
    }
    setError(
      chosenFiles.length > 1 ? `This tool organizes one PDF at a time, so only ${chosen.name} was opened.` : null,
    );
    clearEditing();
    setFile(chosen);
    setAnnouncement(`${chosen.name} opened.`);
  }

  const byId = (id: string) => items.find((item) => item.id === id);

  function rotate(ids: ReadonlySet<string>) {
    const next = rotateItems(items, ids);
    const only = ids.size === 1 ? next.find((item) => ids.has(item.id)) : undefined;
    apply(
      next,
      only
        ? `${capitalize(itemName(only))} rotated to ${only.rotation}°.`
        : `${pagesText(ids.size)} rotated 90° clockwise.`,
    );
  }

  function duplicate(ids: ReadonlySet<string>) {
    const next = duplicateItems(items, ids, newId);
    const what = ids.size === 1 ? capitalize(itemName(byId([...ids][0])!)) : pagesText(ids.size);
    apply(next, `${what} duplicated. ${pagesText(next.length)} in total.`);
  }

  function remove(ids: ReadonlySet<string>) {
    if (!canRemove(items, ids)) {
      setAnnouncement("A PDF needs at least one page, so not every page can be deleted.");
      return;
    }
    const next = removeItems(items, ids);
    const what = ids.size === 1 ? capitalize(itemName(byId([...ids][0])!)) : pagesText(ids.size);
    apply(next, `${what} deleted. ${pagesText(next.length)} left.`);
  }

  function move(from: number, to: number) {
    const item = items[from];
    if (!item || to < 0 || to >= items.length || from === to) return;
    apply(moveItems(items, from, to), `${capitalize(itemName(item))} moved to position ${to + 1} of ${items.length}.`);
  }

  function addBlank(index: number) {
    const next = insertBlank(items, index, newId);
    apply(next, `Blank page added at position ${Math.min(index, items.length) + 1}. ${pagesText(next.length)} in total.`);
  }

  function undo() {
    const previous = past.at(-1);
    if (!previous) return;
    setEdits({ items: previous, past: past.slice(0, -1) });
    setAnnouncement(`Last change undone. ${pagesText(previous.length)}.`);
  }

  function reset() {
    apply(original, `Back to the original ${pagesText(pageCount)}.`);
  }

  function toggleMode() {
    const next = mode === "single" ? "select" : "single";
    setMode(next);
    setSelected(new Set());
    setAnnouncement(next === "select" ? "Select mode. Tap pages to select them." : "Select mode off.");
  }

  const toggle = useCallback(
    (id: string) => {
      const next = new Set(latestSelection.current);
      const adding = !next.has(id);
      if (adding) next.add(id);
      else next.delete(id);
      latestSelection.current = next;
      setSelected(next);
      const item = items.find((i) => i.id === id);
      setAnnouncement(
        `${item ? capitalize(itemName(item)) : "Page"} ${adding ? "selected" : "unselected"}. ${next.size} selected.`,
      );
    },
    [items],
  );

  function selectAll() {
    setSelected(new Set(items.map((item) => item.id)));
    setAnnouncement(`All ${pagesText(items.length)} selected.`);
  }

  function clearSelection() {
    setSelected(new Set());
    setAnnouncement("No pages selected.");
  }

  function removeSelected() {
    remove(selection);
    setSelected(new Set());
  }

  async function save() {
    if (!file || items.length === 0) return;
    const token = ++generation.current;
    const counts = { pages: items.length };
    const name = `${safeBaseName(file.name)}-organized.pdf`;
    setError(null);
    setPhase({ kind: "saving", percent: 0 });
    setAnnouncement(`Saving your ${pagesText(items.length)} PDF.`);
    trackToolEvent("organize-pdf", "started", counts);

    // Loaded on first use: keeps the organize client (and its worker) out of the initial page load.
    let runOrganize: typeof import("@/lib/browser/organize-client").runOrganize;
    try {
      ({ runOrganize } = await import("@/lib/browser/organize-client"));
    } catch {
      if (generation.current !== token) return;
      setPhase({ kind: "editing" });
      trackToolEvent("organize-pdf", "failed", { ...counts, reason: "load" });
      setError("The organize tool could not load. Check your connection and reload the page. Your file stays on your device.");
      return;
    }
    if (generation.current !== token) return; // cancelled while loading
    const current = runOrganize(file, toOrganizePages(items), {
      onProgress: (fraction) => setPhase((p) => (p.kind === "saving" ? { ...p, percent: fraction * 100 } : p)),
    });
    run.current = current;

    try {
      const result = await current.result;
      if (generation.current !== token) return;
      setPhase({
        kind: "done",
        name,
        url: URL.createObjectURL(result.blob),
        size: result.blob.size,
        pageCount: result.pageCount,
      });
      setAnnouncement(`Done. Your ${pagesText(result.pageCount)} PDF is ready to download.`);
      trackToolEvent("organize-pdf", "completed", counts);
    } catch (e) {
      if (generation.current !== token) return;
      const failure = e as OrganizeRunError;
      if (failure.reason === "cancelled") return; // cancelSave already updated the UI
      // Only the failure category is sent, never the message.
      trackToolEvent("organize-pdf", "failed", { ...counts, reason: failure.reason ?? "unknown" });
      const message = saveErrorMessage(failure);
      setPhase({ kind: "editing" });
      setError(message);
      setAnnouncement(`Saving failed. ${message}`);
    } finally {
      if (run.current === current) run.current = null;
    }
  }

  function cancelSave() {
    trackToolEvent("organize-pdf", "cancelled", { pages: items.length });
    generation.current += 1;
    run.current?.cancel();
    run.current = null;
    setPhase({ kind: "editing" });
    setAnnouncement("Saving cancelled. Your file and changes are still here.");
  }

  function keepEditing() {
    setPhase({ kind: "editing" });
    setAnnouncement("Back to editing. Your changes are still here.");
  }

  function startOver() {
    generation.current += 1;
    run.current?.cancel();
    run.current = null;
    setFile(null);
    clearEditing();
    setError(null);
    setPhase({ kind: "editing" });
    setAnnouncement("Cleared. Select a PDF file to start again.");
  }

  const onDownload = () =>
    trackToolEvent("organize-pdf", "downloaded", { pages: phase.kind === "done" ? phase.pageCount : items.length });

  return (
    <div className="flex flex-col gap-4">
      {error && <ErrorMessage onDismiss={() => setError(null)}>{error}</ErrorMessage>}

      {phase.kind === "done" ? (
        <ResultPanel
          title="Your PDF is ready"
          detail={`${pagesText(phase.pageCount)}, ${formatFileSize(phase.size)}.`}
          action={
            <div className="flex flex-col items-center gap-2">
              <Button size="lg" asChild>
                <a href={phase.url} download={phase.name} onClick={onDownload}>
                  <Download aria-hidden="true" />
                  Download {phase.name}
                </a>
              </Button>
              <Button variant="outline" onClick={keepEditing}>
                Keep editing
              </Button>
            </div>
          }
          onStartOver={startOver}
        />
      ) : phase.kind === "saving" ? (
        <ProgressPanel label="Saving your PDF" percent={phase.percent} onCancel={cancelSave} />
      ) : !file ? (
        <DropZone onFiles={selectFile} buttonLabel="Select a PDF file" multiple={false} />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3 rounded-lg border bg-card p-3">
            <FileText className="size-6 shrink-0 text-muted-foreground" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              {/* File names are untrusted: rendered as plain text only. */}
              <p className="truncate text-sm font-medium" title={file.name}>
                {file.name}
              </p>
              <p className="text-xs text-muted-foreground">
                {formatFileSize(file.size)}
                {doc.status === "ready" &&
                  ` · ${pagesText(pageCount)}${items.length !== pageCount ? ` → ${pagesText(items.length)}` : ""}`}
              </p>
            </div>
            <Button variant="outline" onClick={startOver}>
              Choose a different file
            </Button>
          </div>

          {doc.status === "error" ? (
            <ErrorMessage>
              {doc.reason === "password"
                ? "This PDF is password protected. Protected PDFs can't be organized yet. Remove the password in a PDF reader, then select the file again."
                : doc.reason === "timeout"
                  ? "Opening this PDF took too long, so it was stopped. The file may be damaged. Try another file."
                  : "This file can't be read. It may be damaged. Choose a different file."}
            </ErrorMessage>
          ) : doc.status === "loading" ? (
            <p className="text-sm text-muted-foreground" role="status">
              Opening the PDF…
            </p>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="outline" onClick={undo} disabled={past.length === 0}>
                  <Undo2 aria-hidden="true" />
                  Undo
                </Button>
                <Button variant="ghost" onClick={reset} disabled={unchanged}>
                  Reset
                </Button>
                <Button variant="ghost" onClick={() => addBlank(items.length)}>
                  <Plus aria-hidden="true" />
                  Add blank page
                </Button>
                <Button
                  variant="outline"
                  onClick={toggleMode}
                  className={mode === "select" ? "border-primary bg-primary/5 text-primary hover:text-primary" : undefined}
                >
                  <SquareCheckBig aria-hidden="true" />
                  {mode === "select" ? "Done selecting" : "Select pages"}
                </Button>
                <Button size="lg" className="w-full sm:ml-auto sm:w-auto" onClick={save}>
                  Save PDF
                </Button>
              </div>

              <PageSorter
                items={items}
                pages={pages}
                onVisible={request}
                mode={mode}
                selected={selection}
                onToggle={toggle}
                onMove={move}
                onRotate={(id) => rotate(new Set([id]))}
                onDuplicate={(id) => duplicate(new Set([id]))}
                onRemove={(id) => remove(new Set([id]))}
                onInsertBlank={addBlank}
              />

              {mode === "select" && (
                <div
                  role="group"
                  aria-label="Actions for selected pages"
                  className="sticky bottom-3 z-20 flex flex-wrap items-center gap-2 rounded-xl border bg-background p-2 shadow-lg"
                >
                  <p className="min-w-24 px-2 text-sm font-semibold tabular-nums">
                    {selection.size === 0 ? "None selected" : `${selection.size} selected`}
                  </p>
                  <Button variant="ghost" onClick={selectAll}>
                    Select all
                  </Button>
                  <span className="hidden flex-1 sm:block" />
                  <Button variant="outline" onClick={() => rotate(selection)} disabled={selection.size === 0}>
                    <RotateCwSquare aria-hidden="true" />
                    Rotate
                  </Button>
                  <Button variant="outline" onClick={() => duplicate(selection)} disabled={selection.size === 0}>
                    <Copy aria-hidden="true" />
                    Duplicate
                  </Button>
                  <Button
                    variant="outline"
                    className="text-destructive hover:text-destructive"
                    onClick={removeSelected}
                    disabled={!canRemove(items, selection)}
                  >
                    <Trash2 aria-hidden="true" />
                    Delete
                  </Button>
                  <Button variant="ghost" onClick={clearSelection} disabled={selection.size === 0}>
                    Clear
                  </Button>
                </div>
              )}
            </>
          )}
        </>
      )}

      {/* Screen-reader announcements for edits, progress and results. */}
      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>
    </div>
  );
}
