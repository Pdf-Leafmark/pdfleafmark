"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Plus } from "lucide-react";
import { DropZone } from "@/components/tool/drop-zone";
import { FileCard } from "@/components/tool/file-card";
import { editProblem } from "@/components/tool/open-problem";
import { SavePanel, useSaveRun } from "@/components/tool/save-run";
import { ErrorMessage } from "@/components/tool/status-panels";
import { usePagePreviews } from "@/components/tool/use-page-previews";
import { Button } from "@/components/ui/button";
import { MAX_PAGE_NUMBERS_BYTES, pickOnePdf } from "@/lib/files";
import { planNumbers, type LabelGroup, type NumberSection } from "@/lib/pdf/page-number-plan";
import { parsePageRanges, selectedPages } from "@/lib/pdf/page-ranges";
import { safeBaseName } from "@/lib/pdf/split-plan";
import { CommonSettings, DEFAULT_COMMON, toPlacement, type CommonLook } from "./common-settings";
import { PageNumbersPreview } from "./page-numbers-preview";
import { DEFAULT_LOOK, SectionCard } from "./section-card";

/** Preview bitmap width in device pixels: a large page on a high-density screen. */
const PREVIEW_WIDTH = 1000;

interface EditedSection extends Omit<NumberSection, "pages"> {
  id: number;
  /** Null means every page, until the visitor types something. */
  pages: string | null;
}

const FIRST_SECTION: EditedSection = { ...DEFAULT_LOOK, id: 1, pages: null };

const pagesText = (n: number) => `${n} ${n === 1 ? "page" : "pages"}`;

export function PageNumbersTool() {
  const [file, setFile] = useState<File | null>(null);
  const [common, setCommon] = useState<CommonLook>(DEFAULT_COMMON);
  const [edited, setEdited] = useState<readonly EditedSection[]>([FIRST_SECTION]);
  /** The section whose settings are shown, or null if all are folded away. */
  const [openId, setOpenId] = useState<number | null>(FIRST_SECTION.id);
  /** The section that was just added. */
  const [addedId, setAddedId] = useState<number | null>(null);
  const [pageIndex, setPageIndex] = useState(0);
  const [error, setError] = useState<ReactNode>(null);
  const [announcement, setAnnouncement] = useState("");
  const addButton = useRef<HTMLButtonElement>(null);
  const save = useSaveRun({ tool: "add-page-numbers", toolName: "page number", setError, announce: setAnnouncement });
  const { doc, pages, request } = usePagePreviews(file, PREVIEW_WIDTH);

  const pageCount = doc.status === "ready" ? doc.pageCount : 0;
  const sections = useMemo(() => {
    const everyPage = pageCount > 1 ? `1-${pageCount}` : "1";
    return edited.map((section) => ({ ...section, pages: section.pages ?? everyPage }));
  }, [edited, pageCount]);
  const plan = useMemo(
    () => (pageCount > 0 ? planNumbers(sections, pageCount) : { groups: [], errors: [] }),
    [sections, pageCount],
  );
  /** The number on each page, by 0-based page. */
  const labels = useMemo(() => {
    const byPage = new Map<number, { text: string; group: LabelGroup; section: number }>();
    plan.groups.forEach((group, section) => {
      for (const { page, text } of group.labels) byPage.set(page, { text, group, section });
    });
    return byPage;
  }, [plan]);
  const placement = toPlacement(common);
  const hasErrors = plan.errors.some((errors) => Object.keys(errors).length > 0);
  const canSave = !hasErrors && labels.size > 0;
  const label = labels.get(pageIndex) ?? null;

  // Only the page being looked at is rendered.
  useEffect(() => {
    if (doc.status === "ready") request(pageIndex);
  }, [doc.status, pageIndex, request]);

  function clearEditing() {
    setCommon(DEFAULT_COMMON);
    setEdited([FIRST_SECTION]);
    setOpenId(FIRST_SECTION.id);
    setAddedId(null);
    setPageIndex(0);
  }

  function selectFile(files: File[]) {
    const picked = pickOnePdf(files, MAX_PAGE_NUMBERS_BYTES, "numbers");
    setError(picked.error);
    if (!picked.file) return;
    clearEditing();
    setFile(picked.file);
    setAnnouncement(`${picked.file.name} opened.`);
  }

  function changeSection(id: number, changes: Partial<NumberSection>) {
    setEdited((current) => current.map((section) => (section.id === id ? { ...section, ...changes } : section)));
  }

  function toggleSection({ id, pages: range }: { id: number; pages: string }) {
    setAddedId(null);
    if (openId === id) {
      setOpenId(null);
      return;
    }
    setOpenId(id);
    // Show what the settings are about, unless it is in view already.
    const parsed = parsePageRanges(range, pageCount);
    const own = parsed.ok ? selectedPages(parsed.ranges) : new Set<number>();
    if (own.size > 0 && !own.has(pageIndex)) setPageIndex(Math.min(...own));
  }

  /** Copies the look of the last section, so only the pages have to be filled in. */
  function addSection() {
    const id = Math.max(...edited.map((section) => section.id)) + 1;
    setEdited([...edited, { ...edited[edited.length - 1], id, pages: "", start: "1" }]);
    setOpenId(id);
    setAddedId(id);
    setAnnouncement(`Section ${edited.length + 1} added. Type its pages.`);
  }

  function removeSection(id: number) {
    const index = edited.findIndex((section) => section.id === id);
    const left = edited.filter((section) => section.id !== id);
    setEdited(left);
    setOpenId(left[Math.max(0, index - 1)].id);
    setAddedId(null);
    setAnnouncement(`Section ${index + 1} removed.`);
    // Its button is gone, so the focus needs a new place.
    addButton.current?.focus({ preventScroll: true });
  }

  function savePdf() {
    if (!file || !canSave) return;
    void save.start({
      name: `${safeBaseName(file.name)}-numbered.pdf`,
      pages: pageCount,
      load: async () => {
        const { runPageNumbers } = await import("@/lib/browser/page-numbers-client");
        return (onProgress) => runPageNumbers(file, { placement, groups: plan.groups }, onProgress);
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

  function pageNote() {
    if (!label) return "No number";
    return sections.length > 1 ? `Section ${label.section + 1}: "${label.text}"` : `Shows "${label.text}"`;
  }

  function editor() {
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
      <div className="grid items-start gap-6 md:grid-cols-[20rem_minmax(0,1fr)] lg:grid-cols-[22.5rem_minmax(0,1fr)]">
        {/* On phones the preview comes first and stays in view while the settings scroll. */}
        <div className="sticky top-0 z-10 min-w-0 md:top-2 md:order-last">
          <PageNumbersPreview
            page={pages[pageIndex]}
            index={pageIndex}
            pageCount={pageCount}
            onPage={setPageIndex}
            placement={placement}
            label={label}
            note={pageNote()}
          />
        </div>
        <div className="flex min-w-0 flex-col gap-5">
          <CommonSettings settings={common} onChange={(changes) => setCommon((current) => ({ ...current, ...changes }))} />
          {sections.map((section, index) => (
            <SectionCard
              key={section.id}
              number={index + 1}
              section={section}
              errors={plan.errors[index]}
              open={openId === section.id}
              onToggle={() => toggleSection(section)}
              onChange={(changes) => changeSection(section.id, changes)}
              onRemove={sections.length > 1 ? () => removeSection(section.id) : undefined}
              focusPages={addedId === section.id}
              pageCount={pageCount}
            />
          ))}
          <div>
            <Button
              ref={addButton}
              variant="outline"
              size="lg"
              onClick={addSection}
              className="w-full border-2 border-dashed border-primary font-semibold text-primary hover:bg-primary/5 hover:text-primary"
            >
              <Plus aria-hidden="true" />
              Add section
            </Button>
            <p className="mt-1.5 text-sm text-muted-foreground">
              For a part with its own numbering, such as i, ii, iii for a preface.
            </p>
          </div>
          <div className="flex flex-col gap-2 text-center">
            <Button size="lg" onClick={savePdf} disabled={!canSave}>
              Save PDF
            </Button>
            <p role="status" className="text-sm text-muted-foreground">
              {hasErrors ? "Fix the marked setting first" : `${labels.size} of ${pagesText(pageCount)} will be numbered`}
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
        <FileCard file={file} pages={doc.status === "ready" && pagesText(pageCount)} onChooseOther={startOver} />
        {editor()}
      </>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {error && <ErrorMessage onDismiss={() => setError(null)}>{error}</ErrorMessage>}
      {content()}
      {/* Screen-reader announcements for opened files, sections, progress and results. */}
      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>
    </div>
  );
}
