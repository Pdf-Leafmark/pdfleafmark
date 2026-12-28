"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { DropZone } from "@/components/tool/drop-zone";
import { FileCard } from "@/components/tool/file-card";
import { editProblem } from "@/components/tool/open-problem";
import { SavePanel, useSaveRun } from "@/components/tool/save-run";
import { ErrorMessage } from "@/components/tool/status-panels";
import { usePagePreviews } from "@/components/tool/use-page-previews";
import { Button } from "@/components/ui/button";
import { readImageMark, type MarkPicture } from "@/lib/browser/watermark-image";
import { MAX_ANNOTATE_BYTES, imageFileError, pickOnePdf } from "@/lib/files";
import { safeBaseName } from "@/lib/pdf/split-plan";
import { findWords, type Word } from "@/lib/pdf/text-markup";
import { PageEditor, type PageEditorHandle } from "./page-editor";
import { SignatureDialog } from "./signature-dialog";
import { ToolOptions } from "./tool-options";
import { ActionBar, ToolButtons } from "./tool-panel";
import { analyticsKind } from "./tools";
import { faceOf, useEditor } from "./use-editor";
import { usePictures, type StoredPicture } from "./use-pictures";

/** Preview bitmap width in device pixels. Enough to stay readable when zoomed in. */
const PREVIEW_WIDTH = 1600;

const NO_WORDS: readonly Word[] = [];

const countText = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

export function AnnotateTool() {
  const [file, setFile] = useState<File | null>(null);
  const [pageIndex, setPageIndex] = useState(0);
  const [error, setError] = useState<ReactNode>(null);
  const [announcement, setAnnouncement] = useState("");
  const [signing, setSigning] = useState(false);
  const [image, setImage] = useState<StoredPicture | null>(null);
  const [signature, setSignature] = useState<StoredPicture | null>(null);
  const [pageWords, setPageWords] = useState<{ page: number; words: Word[] } | null>(null);
  const pictures = usePictures();
  const editor = useEditor({
    announce: setAnnouncement,
    onLimit: () => setError("This PDF has the most annotations that can be added at once. Save it, then open the new file to add more."),
    onPage: setPageIndex,
  });
  const save = useSaveRun({ tool: "annotate-pdf", toolName: "annotate", setError, announce: setAnnouncement });
  const { doc, pages, request, readRuns } = usePagePreviews(file, PREVIEW_WIDTH);
  const pageEditor = useRef<PageEditorHandle>(null);
  const imageInput = useRef<HTMLInputElement>(null);
  const workspaceArea = useRef<HTMLDivElement>(null);
  // Bumped when the document closes, so an image that is still being read is not added to the next one.
  const session = useRef(0);

  const pageCount = doc.status === "ready" ? doc.pageCount : 0;
  const words = pageWords?.page === pageIndex ? pageWords.words : NO_WORDS;
  // A new text box that is still empty is not saved.
  const items = editor.items.filter((item) => item.kind !== "text" || item.text.trim() !== "");
  const editing = file !== null && doc.status === "ready" && save.phase.kind === "editing";

  // Only the page being looked at is rendered and searched for text.
  useEffect(() => {
    if (doc.status !== "ready") return;
    request(pageIndex);
    let stale = false;
    void readRuns(pageIndex).then((runs) => {
      if (!stale) setPageWords({ page: pageIndex, words: findWords(runs) });
    });
    return () => {
      stale = true;
    };
  }, [doc.status, pageIndex, request, readRuns]);

  // On computers the page fills the window, so an opened PDF is brought into view.
  useEffect(() => {
    if (doc.status === "ready" && window.matchMedia("(min-width: 48rem)").matches) workspaceArea.current?.scrollIntoView();
  }, [doc.status]);

  useShortcuts(editing && !signing, editor);

  function showPage(index: number) {
    editor.closeEditing();
    editor.select(null);
    setPageIndex(index);
  }

  function clearEditing() {
    session.current += 1;
    editor.clear();
    pictures.clear();
    setImage(null);
    setSignature(null);
    setSigning(false);
    setPageWords(null);
    setPageIndex(0);
  }

  function selectFile(files: File[]) {
    const picked = pickOnePdf(files, MAX_ANNOTATE_BYTES, "annotates");
    setError(picked.error);
    if (!picked.file) return;
    clearEditing();
    setFile(picked.file);
    setAnnouncement(`${picked.file.name} opened.`);
  }

  async function openImage(next: File) {
    const problem = imageFileError(next);
    if (problem) {
      setError(problem);
      return;
    }
    const current = session.current;
    let picture: MarkPicture;
    try {
      picture = await readImageMark(next);
    } catch {
      setError(`${next.name} can't be opened. It may be damaged or too large. Try another PNG or JPG file.`);
      return;
    }
    if (session.current !== current) return;
    setError(null);
    const stored = pictures.add(picture);
    setImage(stored);
    pageEditor.current?.insert("image", stored);
  }

  function addSignature(picture: MarkPicture) {
    const stored = pictures.add(picture);
    setSignature(stored);
    setSigning(false);
    pageEditor.current?.insert("signature", stored);
  }

  /** Images and signatures have to be made before they can be placed. */
  function withPicture(place: (picture?: StoredPicture) => void) {
    if (editor.tool === "image" && !image) imageInput.current?.click();
    else if (editor.tool === "signature" && !signature) setSigning(true);
    else place((editor.tool === "image" ? image : signature) ?? undefined);
  }

  function savePdf() {
    if (!file || items.length === 0) return;
    editor.closeEditing();
    const pageWidth = (index: number) => {
      const page = pages[index];
      return page?.status === "ready" ? page.width / page.scale : 0;
    };
    void save.start({
      name: `${safeBaseName(file.name)}-annotated.pdf`,
      pages: pageCount,
      kinds: items.map((item) => analyticsKind(item.kind)),
      load: async () => {
        const { runAnnotate } = await import("@/lib/browser/annotate-client");
        const job = { items, pageWidth, picture: (id: string) => pictures.pictures[id].blob, face: faceOf };
        return (onProgress) => runAnnotate(file, job, onProgress);
      },
    });
  }

  function startOver() {
    save.reset();
    clearEditing();
    setFile(null);
    setError(null);
    setAnnouncement("Cleared. Select a PDF file to start again.");
  }

  function workspace() {
    const problem = editProblem(doc, file);
    if (problem) return <ErrorMessage>{problem}</ErrorMessage>;
    if (doc.status === "loading") {
      return (
        <p className="text-sm text-muted-foreground" role="status">
          Opening the PDF…
        </p>
      );
    }
    return (
      // Computers: a slim panel with the tools and options beside the page. It grows past the site's column, up to 90rem,
      // so the page is large at 100%. Phones: the page, the options, then the tools in a bar at the bottom.
      <div
        ref={workspaceArea}
        className="flex scroll-mt-4 flex-col gap-4 md:mx-[min(0px,calc(50%-min(50vw-2rem,45rem)))] md:grid md:grid-cols-[10.5rem_minmax(0,1fr)] md:grid-rows-[auto_1fr] md:gap-y-0"
      >
        <div className="sticky bottom-0 z-20 order-3 min-w-0 rounded-xl border bg-card shadow-lg md:static md:order-none md:rounded-b-none md:shadow-none">
          <ActionBar editor={editor} />
          <ToolButtons editor={editor} />
        </div>
        <div className="order-1 min-w-0 md:sticky md:top-4 md:order-none md:col-start-2 md:row-span-2 md:row-start-1 md:self-start">
          <PageEditor
            ref={pageEditor}
            page={pages[pageIndex]}
            index={pageIndex}
            pageCount={pageCount}
            onPage={showPage}
            editor={editor}
            words={words}
            pictures={pictures.pictures}
            onPlace={withPicture}
            announce={setAnnouncement}
          />
        </div>
        <div className="order-2 flex min-w-0 flex-col gap-5 md:order-none md:self-start md:rounded-b-xl md:border md:border-t-0 md:bg-card md:p-2">
          <ToolOptions
            editor={editor}
            hasText={words.length > 0}
            hasImage={image !== null}
            hasSignature={signature !== null}
            onChooseImage={() => imageInput.current?.click()}
            onSignature={() => setSigning(true)}
            onInsert={() => {
              const { tool } = editor;
              if (tool !== "select") withPicture((picture) => pageEditor.current?.insert(tool, picture));
            }}
          />
          <input
            ref={imageInput}
            data-testid="annotate-image"
            type="file"
            accept="image/png,image/jpeg"
            aria-label="Image file"
            className="hidden"
            onChange={(e) => {
              const next = e.target.files?.[0];
              if (next) void openImage(next);
              e.target.value = "";
            }}
          />
          <div className="flex flex-col gap-2 text-center">
            <Button size="lg" onClick={savePdf} disabled={items.length === 0}>
              Save PDF
            </Button>
            <p role="status" className="text-sm text-muted-foreground">
              {items.length === 0 ? "Nothing added yet" : `${countText(items.length, "annotation")} added`}
            </p>
          </div>
        </div>
      </div>
    );
  }

  function content() {
    if (save.phase.kind !== "editing") return <SavePanel save={save} onStartOver={startOver} />;
    if (!file) return <DropZone onFiles={selectFile} buttonLabel="Select a PDF file" multiple={false} />;
    return (
      <>
        <FileCard file={file} pages={doc.status === "ready" && countText(pageCount, "page")} onChooseOther={startOver} />
        {workspace()}
      </>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {error && <ErrorMessage onDismiss={() => setError(null)}>{error}</ErrorMessage>}
      {content()}
      {signing && <SignatureDialog onUse={addSignature} onClose={() => setSigning(false)} />}
      {/* Screen-reader announcements for opened files, changes, progress and results. */}
      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>
    </div>
  );
}

/** Undo, redo and delete from the keyboard, except while typing. */
function useShortcuts(active: boolean, editor: ReturnType<typeof useEditor>) {
  const latest = useRef(editor);
  useEffect(() => {
    latest.current = editor;
  });
  useEffect(() => {
    if (!active) return;
    function onKeyDown(event: KeyboardEvent) {
      const { undo, redo, canUndo, canRedo, selected, remove } = latest.current;
      const target = event.target as Element;
      if (target.matches("textarea, select, input:not([type=radio], [type=range], [type=color])")) return;
      const key = event.key.toLowerCase();
      if ((event.ctrlKey || event.metaKey) && !event.altKey && (key === "z" || key === "y")) {
        event.preventDefault();
        const again = key === "y" || event.shiftKey;
        if (again && canRedo) redo();
        if (!again && canUndo) undo();
        return;
      }
      const onPage = target === document.body || target.closest("[data-annotate-page]") !== null;
      if ((key === "delete" || key === "backspace") && selected && onPage) {
        event.preventDefault();
        remove(selected.id);
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [active]);
}
