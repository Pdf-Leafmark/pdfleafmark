"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Copy, Plus, RotateCwSquare, SquareCheckBig, Trash2, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropZone } from "@/components/tool/drop-zone";
import { FileCard } from "@/components/tool/file-card";
import { editProblem } from "@/components/tool/open-problem";
import { SavePanel, useSaveRun } from "@/components/tool/save-run";
import { ErrorMessage } from "@/components/tool/status-panels";
import { usePagePreviews } from "@/components/tool/use-page-previews";
import { MAX_ORGANIZE_BYTES, pickOnePdf } from "@/lib/files";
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
import { PageSorter, capitalize, itemName, type EditMode } from "./page-sorter";

/** The edited page list and the lists before it, for Undo. Null means "the original pages". */
interface Edits {
  items: OrganizeItem[];
  past: OrganizeItem[][];
}

/** Preview bitmap width in device pixels: a ~150 px tile at up to 1.5x, sharp enough for a thumbnail. */
const PREVIEW_WIDTH = 240;

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const pagesText = (n: number) => plural(n, "page", "pages");

export function OrganizeTool() {
  const [file, setFile] = useState<File | null>(null);
  const [edits, setEdits] = useState<Edits | null>(null);
  const [mode, setMode] = useState<EditMode>("single");
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set());
  const [error, setError] = useState<ReactNode>(null);
  const [announcement, setAnnouncement] = useState("");
  const save = useSaveRun({ tool: "organize-pdf", toolName: "organize", setError, announce: setAnnouncement });
  const lastId = useRef(0);
  const newId = useCallback(() => `n${++lastId.current}`, []);
  const { doc, pages, request } = usePagePreviews(file, PREVIEW_WIDTH);

  const pageCount = doc.status === "ready" ? doc.pageCount : 0;
  const problem = editProblem(doc, file);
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
    const { file: chosen, error: problem } = pickOnePdf(chosenFiles, MAX_ORGANIZE_BYTES, "organizes");
    setError(problem);
    if (!chosen) return;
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

  function savePdf() {
    if (!file || items.length === 0) return;
    void save.start({
      name: `${safeBaseName(file.name)}-organized.pdf`,
      pages: items.length,
      load: async () => {
        const { runOrganize } = await import("@/lib/browser/organize-client");
        return (onProgress) => runOrganize(file, toOrganizePages(items), { onProgress });
      },
    });
  }

  function startOver() {
    save.reset();
    setFile(null);
    clearEditing();
    setError(null);
    setAnnouncement("Cleared. Select a PDF file to start again.");
  }

  return (
    <div className="flex flex-col gap-4">
      {error && <ErrorMessage onDismiss={() => setError(null)}>{error}</ErrorMessage>}

      {save.phase.kind !== "editing" ? (
        <SavePanel save={save} onStartOver={startOver} />
      ) : !file ? (
        <DropZone onFiles={selectFile} buttonLabel="Select a PDF file" multiple={false} />
      ) : (
        <>
          <FileCard
            file={file}
            pages={
              doc.status === "ready" &&
              `${pagesText(pageCount)}${items.length !== pageCount ? ` → ${pagesText(items.length)}` : ""}`
            }
            onChooseOther={startOver}
          />

          {problem ? (
            <ErrorMessage>{problem}</ErrorMessage>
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
                <Button size="lg" className="w-full sm:ml-auto sm:w-auto" onClick={savePdf}>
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
