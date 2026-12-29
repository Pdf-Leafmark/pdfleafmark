"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { DropZone } from "@/components/tool/drop-zone";
import { FileCard } from "@/components/tool/file-card";
import { editProblem, openErrorMessage } from "@/components/tool/open-problem";
import { SavePanel, useSaveRun } from "@/components/tool/save-run";
import { SignatureDialog } from "@/components/tool/signature-dialog";
import { ErrorMessage } from "@/components/tool/status-panels";
import { usePagePreviews } from "@/components/tool/use-page-previews";
import { usePictures } from "@/components/tool/use-pictures";
import { useUndoKeys } from "@/components/tool/use-undo-keys";
import { trackToolEvent } from "@/lib/analytics/track";
import type { MarkPicture } from "@/lib/browser/watermark-image";
import { MAX_FILL_FORM_BYTES, pickOnePdf } from "@/lib/files";
import { MAX_ANSWERS_BYTES, keptFields, readAnswersFile, writeAnswersFile } from "@/lib/form/answers-file";
import { missingFields, type FormField, type SignatureField } from "@/lib/form/fields";
import { safeBaseName } from "@/lib/pdf/split-plan";
import { ActionBar, AnswersFile, CurrentField, Progress, SaveOptions } from "./fill-panel";
import { FormPage } from "./form-page";
import { FormNotices, MissingFields, NoFields } from "./messages";
import { useFormAnswers } from "./use-form-answers";
import { useFormData, type FormState } from "./use-form-data";

/** Preview bitmap width in device pixels. Enough to stay readable when zoomed in. */
const PREVIEW_WIDTH = 1600;

const NO_FIELDS: readonly FormField[] = [];

const countText = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

/** Why the form could not be read and what to do next. */
function formProblem(state: FormState, file: File | null): ReactNode {
  if (state.status !== "error") return null;
  switch (state.reason) {
    case "too-many":
      return "This form has too many fields to fill in here. Split the PDF into smaller parts first.";
    case "memory":
    case "worker":
      return "Your browser ran out of memory while opening this PDF. Try a smaller file, or use a computer instead of a phone.";
    case "load":
      return "The form tool could not load. Check your connection and reload the page. Your file stays on your device.";
    case "timeout":
      return openErrorMessage("timeout", file);
    default:
      return openErrorMessage("invalid", file);
  }
}

export function FillFormTool() {
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<ReactNode>(null);
  const [announcement, setAnnouncement] = useState("");
  const [signing, setSigning] = useState<SignatureField | null>(null);
  const [lock, setLock] = useState(false);
  const [warned, setWarned] = useState(false);
  const [imported, setImported] = useState<string | null>(null);
  const workspaceArea = useRef<HTMLDivElement>(null);
  // Bumped when the document closes, so an answers file that is still being read is not used for the next one.
  const session = useRef(0);
  const pictures = usePictures();
  const { doc, pages, request } = usePagePreviews(file, PREVIEW_WIDTH);
  const formState = useFormData(file);
  const data = formState.status === "ready" ? formState.form : null;
  const fields = data?.fields ?? NO_FIELDS;
  const form = useFormAnswers({ fields, announce: setAnnouncement });
  const save = useSaveRun({ tool: "fill-pdf-form", toolName: "form", setError, announce: setAnnouncement });

  const pageCount = doc.status === "ready" ? doc.pageCount : 0;
  const missing = missingFields(form.stops, form.answers);
  const ready = doc.status === "ready" && !doc.encrypted && data !== null;
  const nothingToFill = formState.status === "error" && ["no-fields", "xfa"].includes(formState.reason);
  useUndoKeys(ready && !signing && save.phase.kind === "editing", form);

  const { reset, page } = form;
  useEffect(() => {
    if (data) reset(data.answers);
  }, [data, reset]);

  // Only the page being looked at is rendered, without the fields that get an input.
  useEffect(() => {
    if (ready && data) request(page, data.covered);
  }, [ready, data, page, request]);

  // On computers the page fills the window, so an opened form is brought into view.
  useEffect(() => {
    if (ready && window.matchMedia("(min-width: 48rem)").matches) workspaceArea.current?.scrollIntoView();
  }, [ready]);

  useEffect(() => {
    if (nothingToFill && pageCount > 0) trackToolEvent("fill-pdf-form", "failed", { pages: pageCount, reason: "no-fields" });
  }, [nothingToFill, pageCount]);

  function clear() {
    session.current += 1;
    pictures.clear();
    form.reset({});
    setSigning(null);
    setLock(false);
    setWarned(false);
    setImported(null);
  }

  function selectFile(files: File[]) {
    const picked = pickOnePdf(files, MAX_FILL_FORM_BYTES, "fills in");
    setError(picked.error);
    if (!picked.file) return;
    clear();
    setFile(picked.file);
    setAnnouncement(`${picked.file.name} opened.`);
  }

  function startOver() {
    save.reset();
    clear();
    setFile(null);
    setError(null);
    setAnnouncement("Cleared. Select a PDF file to start again.");
  }

  function sign(picture: MarkPicture) {
    if (!signing) return;
    form.answer(signing.id, pictures.add(picture).id);
    setSigning(null);
  }

  function savePdf() {
    if (!file || !data) return;
    form.settle();
    setWarned(false);
    void save.start({
      name: `${safeBaseName(file.name)}-filled.pdf`,
      pages: pageCount,
      load: async () => {
        const { runFillForm } = await import("@/lib/browser/fill-form-client");
        const job = { form: data, answers: form.answers, picture: (id: string) => pictures.pictures[id].blob, lock };
        return (onProgress) => runFillForm(file, job, onProgress);
      },
    });
  }

  function exportAnswers() {
    if (!file) return;
    const url = URL.createObjectURL(new Blob([writeAnswersFile(fields, form.answers)], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `${safeBaseName(file.name)}-answers.json`;
    link.click();
    // Not right away: some browsers start the download a moment later.
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    setAnnouncement("Answers file saved on your device.");
  }

  async function importAnswers(answersFile: File) {
    setImported(null);
    if (answersFile.size > MAX_ANSWERS_BYTES) {
      setError(`${answersFile.name} is too large to be an answers file. Choose one that was exported here.`);
      return;
    }
    const current = session.current;
    const text = await answersFile.text().catch(() => "");
    if (session.current !== current) return;
    const result = readAnswersFile(text, fields);
    if (!result) {
      setError(`${answersFile.name} is not an answers file. Choose one that was exported here.`);
      return;
    }
    setError(null);
    const { matched, total } = result;
    if (matched > 0) form.fillIn(result.answers);
    const message =
      matched === total ? `${countText(matched, "answer")} filled in.` : `${matched} of ${countText(total, "answer")} filled in. The others don't fit this form.`;
    setImported(message);
    setAnnouncement(message);
  }

  function workspace() {
    if (nothingToFill && doc.status !== "error") return <NoFields xfa={formState.status === "error" && formState.reason === "xfa"} />;
    const problem = editProblem(doc, file) ?? (doc.status === "ready" ? formProblem(formState, file) : null);
    if (problem) return <ErrorMessage>{problem}</ErrorMessage>;
    if (!ready || !data) {
      return (
        <p className="text-sm text-muted-foreground" role="status">
          Opening the PDF…
        </p>
      );
    }
    return (
      <>
        <FormNotices calculated={data.calculated} signed={data.signed} />
        {warned && missing.length > 0 && (
          <MissingFields
            fields={missing}
            onShow={() => {
              setWarned(false);
              form.focusOn(missing[0]);
            }}
            onSaveAnyway={savePdf}
          />
        )}
        {/* Computers: a slim panel beside the page, which grows past the site's column, up to 90rem. Phones: the page, a bar
            with the current field that stays at the bottom, then everything else. */}
        <div
          ref={workspaceArea}
          className="flex scroll-mt-4 flex-col gap-4 md:mx-[min(0px,calc(50%-min(50vw-2rem,45rem)))] md:grid md:grid-cols-[14.5rem_minmax(0,1fr)] md:items-start"
        >
          <div className="contents md:flex md:flex-col md:rounded-xl md:border md:bg-card">
            <div className="order-3 rounded-t-xl border border-b-0 bg-card md:order-none md:border-0">
              <ActionBar form={form} />
              <Progress form={form} />
            </div>
            <div className="sticky bottom-0 z-20 order-2 rounded-xl border bg-card shadow-lg md:static md:order-none md:rounded-none md:border-0 md:border-b md:shadow-none">
              <CurrentField form={form} />
            </div>
            <div className="order-4 -mt-4 rounded-b-xl border border-t-0 bg-card md:order-none md:mt-0 md:border-0">
              <AnswersFile
                empty={keptFields(fields, form.answers).length === 0}
                result={imported}
                onExport={exportAnswers}
                onImport={(chosen) => void importAnswers(chosen)}
              />
              <SaveOptions lock={lock} onLock={setLock} onSave={() => (missing.length > 0 ? setWarned(true) : savePdf())} />
            </div>
          </div>
          <div className="order-1 min-w-0 md:sticky md:top-4 md:order-none">
            <FormPage
              page={pages[form.page]}
              size={data.pages[form.page]}
              pageCount={Math.min(pageCount, data.pages.length)}
              fields={fields}
              form={form}
              pictures={pictures.pictures}
              onSign={setSigning}
            />
          </div>
        </div>
      </>
    );
  }

  function content() {
    if (save.phase.kind !== "editing") return <SavePanel save={save} onStartOver={startOver} />;
    if (!file) return <DropZone onFiles={selectFile} buttonLabel="Select a PDF form" multiple={false} />;
    return (
      <>
        <FileCard
          file={file}
          pages={ready && [countText(pageCount, "page"), countText(form.stops.length, "field")].join(" · ")}
          onChooseOther={startOver}
        />
        {workspace()}
      </>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {error && <ErrorMessage onDismiss={() => setError(null)}>{error}</ErrorMessage>}
      {content()}
      {signing && <SignatureDialog onUse={sign} onClose={() => setSigning(null)} />}
      {/* Screen-reader announcements for opened files, changes, progress and results. */}
      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>
    </div>
  );
}
