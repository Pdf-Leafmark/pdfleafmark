import { describe, expect, it } from "vitest";
import { isFillFormRequest, isFillFormResponse } from "./fill-form-messages";
import { readForm, type FormData } from "./form-fields";
import { makeForm } from "./test-fixtures";

const file = new ArrayBuffer(4);
const fill = { type: "fill", file, pictures: [new ArrayBuffer(1)], answers: [{ id: "f0", answer: "x", pictures: [0] }], lock: false };

describe("isFillFormRequest", () => {
  it("accepts reading and filling", () => {
    expect(isFillFormRequest({ type: "read", file })).toBe(true);
    expect(isFillFormRequest(fill)).toBe(true);
    expect(isFillFormRequest({ ...fill, answers: [{ id: "f0", answer: ["a", "b"] }] })).toBe(true);
  });

  it.each([
    null,
    "read",
    { type: "read" },
    { type: "other", file },
    { ...fill, lock: 1 },
    { ...fill, pictures: ["x"] },
    { ...fill, pictures: undefined },
    { ...fill, answers: undefined },
    { ...fill, answers: [{ id: 1, answer: "x" }] },
    { ...fill, answers: [{ id: "f0", answer: 5 }] },
    { ...fill, answers: [{ id: "f0", answer: [5] }] },
    { ...fill, answers: [{ id: "f0", answer: "x", pictures: [1] }] },
    { ...fill, answers: [{ id: "f0", answer: "x", pictures: [-1] }] },
  ])("refuses %j", (data) => {
    expect(isFillFormRequest(data)).toBe(false);
  });
});

describe("isFillFormResponse", () => {
  it("accepts a real form with every type of field", async () => {
    expect(isFillFormResponse({ type: "form", form: await readForm(await makeForm()) })).toBe(true);
  });

  it("refuses forms with a wrong entry", async () => {
    const form = await readForm(await makeForm());
    const change = (index: number, entries: object): FormData => ({
      ...form,
      fields: form.fields.map((field, i) => (i === index ? ({ ...field, ...entries } as typeof field) : field)),
    });
    const of = (type: string) => form.fields.findIndex((field) => field.type === type);
    const [widget] = form.fields[0].widgets;
    const wrong: unknown[] = [
      null,
      { ...form, fields: "x" },
      { ...form, pages: [{ width: "1", height: 1 }] },
      { ...form, answers: { f0: 5 } },
      { ...form, covered: [5] },
      { ...form, signed: "no" },
      change(0, { type: "toString" }),
      change(0, { label: 5 }),
      change(0, { required: 1 }),
      change(0, { color: "red; background: url(x)" }),
      change(0, { align: "top" }),
      change(0, { maxLength: "5" }),
      change(0, { dateFormat: 5 }),
      change(0, { widgets: [{ ...widget, page: 9 }] }),
      change(0, { widgets: [{ ...widget, rect: { x: Number.NaN, y: 0, width: 1, height: 1 } }] }),
      change(0, { widgets: [{ ...widget, option: 5 }] }),
      change(of("dropdown"), { options: ["x"] }),
      change(of("list"), { multiple: 1 }),
      change(of("signature"), { signed: undefined }),
    ];
    for (const one of wrong) expect(isFillFormResponse({ type: "form", form: one }), JSON.stringify(one)).toBe(false);
  });

  it("checks progress, results and errors", () => {
    expect(isFillFormResponse({ type: "progress", done: 1, total: 3 })).toBe(true);
    expect(isFillFormResponse({ type: "done", file, pageCount: 2 })).toBe(true);
    expect(isFillFormResponse({ type: "error", reason: "no-fields" })).toBe(true);
    for (const data of [null, {}, { type: "progress", done: 4, total: 3 }, { type: "done", file: "x", pageCount: 2 }, { type: "error", reason: "a.pdf" }]) {
      expect(isFillFormResponse(data)).toBe(false);
    }
  });
});
