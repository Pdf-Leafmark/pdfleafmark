"use client";

import { useEffect, useId, useRef, type KeyboardEvent } from "react";
import { PageFrame, VIEW, sheetStyle, useKeepMiddle, useShownWidth, type ReadyPage } from "@/components/tool/page-frame";
import type { StoredPicture } from "@/components/tool/use-pictures";
import type { PageState } from "@/components/tool/use-page-previews";
import { inReadingOrder, type FormField, type SignatureField } from "@/lib/form/fields";
import type { Size } from "@/lib/pdf/page-geometry";
import { cn } from "@/lib/utils";
import { FieldControl } from "./field-control";
import type { FormAnswers } from "./use-form-answers";

/** On phones a whole page is too small to type in, so it opens at about its printed size. */
const PHONE_ZOOM = 1.75;

interface FormPageProps {
  page: PageState | undefined;
  /** In points, as the fields are measured. */
  size: Size;
  pageCount: number;
  fields: readonly FormField[];
  form: FormAnswers;
  pictures: Readonly<Record<string, StoredPicture>>;
  onSign: (field: SignatureField) => void;
}

/** One page at a time, with inputs over its fields. */
export function FormPage(props: FormPageProps) {
  const { page, pageCount, form } = props;
  return (
    <PageFrame
      page={page}
      index={form.page}
      pageCount={pageCount}
      onPage={form.showPage}
      startZoom={window.matchMedia("(min-width: 48rem)").matches ? 1 : PHONE_ZOOM}
      unavailable="This page can't be shown, so its fields can't be filled in here. The other pages still can."
    >
      {(shown, zoom) => <Sheet key={form.page} {...props} page={shown} zoom={zoom} />}
    </PageFrame>
  );
}

function Sheet({ page, size, zoom, fields, form, pictures, onSign }: FormPageProps & { page: ReadyPage; zoom: number }) {
  const group = useId();
  const scroller = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const pixels = useShownWidth(sheet) / size.width || 1;
  useKeepMiddle(scroller, sheet, zoom);
  useFocusTarget(scroller, form);

  // The order of the elements is the order of the Tab key.
  const placed = inReadingOrder(
    fields.flatMap((field) =>
      field.widgets
        .filter((widget) => widget.page === form.page)
        .map((widget, i) => ({ key: `${field.id}-${i}`, field, widget, widgets: [widget] })),
    ),
  );

  /** Tab goes on to the next page with fields, and Shift+Tab back. */
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "Tab" || event.ctrlKey || event.altKey || event.metaKey) return;
    const active = event.target as HTMLElement;
    const inputs = [...event.currentTarget.querySelectorAll<HTMLElement>("[data-field]:not(:disabled)")];
    const at = inputs.indexOf(active);
    if (at < 0) return;
    const rest = event.shiftKey ? inputs.slice(0, at) : inputs.slice(at + 1);
    // The buttons of a radio group are one stop.
    if (rest.some((input) => input.dataset.field !== active.dataset.field)) return;
    const next = event.shiftKey
      ? form.stops.findLast(({ widgets }) => widgets[0].page < form.page)
      : form.stops.find(({ widgets }) => widgets[0].page > form.page);
    if (!next) return;
    event.preventDefault();
    form.focusOn(next);
  }

  return (
    <div
      ref={scroller}
      data-page-view
      role="group"
      aria-label={`Page ${form.page + 1}`}
      tabIndex={-1}
      className={cn("overflow-auto overscroll-contain rounded outline-none", VIEW)}
    >
      <div
        ref={sheet}
        data-testid="form-sheet"
        className="relative mx-auto bg-white shadow-sm"
        style={sheetStyle(size, zoom)}
        onKeyDown={onKeyDown}
        onFocus={(event) => {
          const id = (event.target as HTMLElement).dataset.field;
          if (id) form.enter(id);
        }}
        onBlur={form.settle}
      >
        {/* A blob: URL made in this tab, which next/image cannot help with. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={page.url} alt="" className="absolute inset-0 size-full select-none" draggable={false} />
        {placed.map(({ key, field, widget }) => (
          <FieldControl
            key={key}
            field={field}
            widget={widget}
            answer={form.answers[field.id]}
            current={form.current?.id === field.id}
            page={size}
            pixels={pixels}
            neighbours={placed.filter((other) => other.widget !== widget).map((other) => other.widget.rect)}
            group={group}
            pictures={pictures}
            onType={(answer) => form.type(field.id, answer)}
            // Safari does not focus boxes and buttons when they are pressed.
            onAnswer={(answer) => {
              form.enter(field.id);
              form.answer(field.id, answer);
            }}
            onSign={() => {
              form.enter(field.id);
              if (field.type === "signature") onSign(field);
            }}
          />
        ))}
      </div>
    </div>
  );
}

/** Moves to the field that Next, Previous or a message asked for, and shows it with what is printed around it. */
function useFocusTarget(scroller: React.RefObject<HTMLElement | null>, { target, arrived }: FormAnswers) {
  useEffect(() => {
    const view = scroller.current;
    if (!target || !view) return;
    const inputs = [...view.querySelectorAll<HTMLInputElement>("[data-field]")].filter(({ dataset }) => dataset.field === target);
    // The chosen button of a radio group is the one that takes the focus.
    const input = inputs.find(({ checked }) => checked) ?? inputs[0];
    if (!input) return;
    const box = input.getBoundingClientRect();
    const area = view.getBoundingClientRect();
    view.scrollBy({
      top: box.top - area.top - Math.max(0, (area.height - box.height) / 2),
      left: box.left - area.left - Math.max(0, Math.min(40, (area.width - box.width) / 2)),
      behavior: "instant",
    });
    input.focus({ preventScroll: true });
    // The page's area itself can be out of sight, e.g. on phones.
    const shown = view.getBoundingClientRect();
    if (shown.top < 0 || shown.bottom > window.innerHeight) view.scrollIntoView({ block: "start" });
    arrived();
  }, [scroller, target, arrived]);
}
