import { PDFArray, PDFBool, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream, PDFString, decodePDFRawStream } from "pdf-lib";
import { describe, expect, it } from "vitest";
import type { Answer } from "@/lib/form/fields";
import { FillFormError, fillForm, type FillFormOptions } from "./fill-form";
import { acroFormOf, annotationsOf, isWidget, readForm, rectOf } from "./form-fields";
import { PIXEL, corruptPdf, makeEncryptedPdf, makeForm, name, type FormFixtureOptions } from "./test-fixtures";

type Wanted = Record<string, Answer | { answer: Answer; pictures: number[] }>;

const isPlain = (value: Wanted[string]): value is Answer => typeof value === "string" || Array.isArray(value);

/** Fills in a form by the names of its fields. */
async function fill(source: Uint8Array, wanted: Wanted, options: FillFormOptions = {}, pictures: Uint8Array[] = []) {
  const { fields } = await readForm(source);
  const answers = Object.entries(wanted).map(([wantedName, value]) => {
    const id = fields.find((field) => field.name === wantedName)?.id ?? wantedName;
    return isPlain(value) ? { id, answer: value } : { id, ...value };
  });
  return (await fillForm(source, answers, pictures, options)).bytes;
}

async function answersIn(bytes: Uint8Array): Promise<Record<string, Answer>> {
  const { fields, answers } = await readForm(bytes);
  return Object.fromEntries(fields.flatMap((field) => (answers[field.id] ? [[field.name, answers[field.id]]] : [])));
}

const reasonOf = (work: Promise<unknown>) =>
  work.then(
    () => "saved",
    (error: unknown) => (error instanceof FillFormError ? error.reason : error),
  );

/** The drawing operators of a stream, with text shown as text. */
function drawing(stream: unknown): string {
  if (!(stream instanceof PDFRawStream)) throw new Error("No picture");
  return new TextDecoder("latin1")
    .decode(decodePDFRawStream(stream).decode())
    .replace(/<([0-9a-f]+)>/gi, (_, hex: string) => `(${hex.match(/../g)!.map((b) => String.fromCharCode(Number.parseInt(b, 16))).join("")})`);
}

const widgetOf = (doc: PDFDocument, field: string, index = 0): PDFDict => doc.getForm().getField(field).acroField.getWidgets()[index].dict;
const lookOf = (widget: PDFDict) => widget.lookup(name("AP"), PDFDict).lookup(name("N"));
/** Everything drawn on a page itself, including the pictures it uses. */
function pageDrawing(doc: PDFDocument, index: number): string {
  const { node } = doc.getPage(index);
  const objects = node.Resources()?.lookupMaybe(name("XObject"), PDFDict);
  return (objects?.keys() ?? []).map((one) => drawing(objects!.lookup(one))).join("\n");
}

const edit = async (change: FormFixtureOptions["edit"]) => makeForm({ edit: change });

describe("fillForm", () => {
  it("saves every type of answer, and keeps the fields", async () => {
    const wanted = {
      "person.name": "Zoë Example", code: "AB12", born: "01/02/1990", notes: "one\ntwo", agree: "Yes", size: "1", country: "Chile", days: ["Mon", "Wed"],
    };
    const form = await readForm(await makeForm());
    const option = (field: string, index: number) => form.fields.find((one) => one.name === field)!.widgets[index].option!;
    const answers = { ...wanted, agree: option("agree", 0), size: option("size", 1) };
    const saved = await fill(await makeForm(), answers);
    expect(await answersIn(saved)).toEqual({ ...answers, city: "Dhaka", reference: "REF-1" });

    // Another reader sees the same.
    const pdf = (await PDFDocument.load(saved)).getForm();
    expect(pdf.getTextField("person.name").getText()).toBe("Zoë Example");
    expect(pdf.getCheckBox("agree").isChecked()).toBe(true);
    expect(pdf.getRadioGroup("size").getSelected()).toBe("Large");
    expect(pdf.getDropdown("country").getSelected()).toEqual(["Chile"]);
    expect(pdf.getOptionList("days").getSelected()).toEqual(["Mon", "Wed"]);
  });

  it("draws the answers, so that every viewer shows them", async () => {
    const source = await edit((doc) => widgetOf(doc, "days").set(name("Rect"), doc.context.obj([50, 600, 250, 700])));
    const saved = await PDFDocument.load(await fill(source, { "person.name": "Zoe", code: "AB", notes: "one\ntwo", days: ["Tue"] }));
    expect(drawing(lookOf(widgetOf(saved, "person.name")))).toContain("(Zoe)");
    expect(drawing(lookOf(widgetOf(saved, "code")))).toMatch(/\(A\)[\s\S]*\(B\)/);
    expect(drawing(lookOf(widgetOf(saved, "notes")))).toMatch(/\(one\)[\s\S]*\(two\)/);
    expect(drawing(lookOf(widgetOf(saved, "days")))).toMatch(/\(Mon\)[\s\S]*\(Tue\)[\s\S]*\(Wed\)/);
  });

  it("starts a list that is too long at the chosen option", async () => {
    const source = await edit((doc) => widgetOf(doc, "days").set(name("Rect"), doc.context.obj([50, 600, 250, 625])));
    const saved = await PDFDocument.load(await fill(source, { days: ["Tue"] }));
    expect(drawing(lookOf(widgetOf(saved, "days")))).not.toContain("(Mon)");
    expect(drawing(lookOf(widgetOf(saved, "days")))).toContain("(Tue)");
  });

  it("makes long text smaller, so that all of it can be read", async () => {
    const line = "A name that is much too long for its field at the usual size";
    const saved = await PDFDocument.load(await fill(await makeForm(), { "person.name": line, notes: `${line} `.repeat(16) }));
    const sizeOf = (field: string) => Number(/\/Helv ([\d.]+) Tf/.exec(drawing(lookOf(widgetOf(saved, field))))![1]);
    expect(drawing(lookOf(widgetOf(saved, "person.name")))).toContain(`(${line})`);
    expect(sizeOf("person.name")).toBeLessThan(9);
    expect(sizeOf("notes")).toBeLessThan(9);
    const lowest = [...drawing(lookOf(widgetOf(saved, "notes"))).matchAll(/([\d.-]+) Tm/g)].map(([, y]) => Number(y));
    expect(Math.min(...lowest)).toBeGreaterThan(0);
  });

  it("empties answers", async () => {
    const start = await fill(await makeForm(), { country: "Chile", days: ["Mon"], city: "Paris" });
    expect(await answersIn(await fill(start, { country: "", days: [], city: "" }))).toEqual({ reference: "REF-1" });
  });

  it("unticks boxes", async () => {
    const source = await edit((doc) => {
      doc.getForm().getCheckBox("agree").check();
      doc.getForm().getRadioGroup("size").select("Small");
    });
    const saved = (await PDFDocument.load(await fill(source, { agree: "", size: "" }))).getForm();
    expect(saved.getCheckBox("agree").isChecked()).toBe(false);
    expect(saved.getRadioGroup("size").getSelected()).toBeUndefined();
  });

  it("changes only the fields that it is given", async () => {
    const source = await makeForm();
    const before = await PDFDocument.load(source);
    const after = await PDFDocument.load(await fill(source, { "person.name": "Zoe" }));
    for (const field of ["city", "country", "reference"]) {
      expect(drawing(lookOf(widgetOf(after, field)))).toBe(drawing(lookOf(widgetOf(before, field))));
    }
  });

  it.each([
    [0, [1, 0, 0, 1, 0, 0]],
    [90, [0, 1, -1, 0, 20, 0]],
    [180, [-1, 0, 0, -1, 200, 20]],
    [270, [0, -1, 1, 0, 0, 200]],
  ])("turns the text of a field that is turned by %i degrees", async (angle, matrix) => {
    const source = await edit((doc) => {
      const widget = widgetOf(doc, "person.name");
      widget.set(name("MK"), doc.context.obj({ R: angle }));
      widget.set(name("Rect"), doc.context.obj(angle % 180 === 0 ? [50, 700, 250, 720] : [50, 500, 70, 700]));
    });
    const look = lookOf(widgetOf(await PDFDocument.load(await fill(source, { "person.name": "Zoe" })), "person.name")) as PDFRawStream;
    const numbers = (entry: string) => look.dict.lookup(name(entry), PDFArray).asArray().map((n) => (n as PDFNumber).asNumber());
    expect(numbers("Matrix")).toEqual(matrix);
    expect(numbers("BBox")).toEqual([0, 0, 200, 20]);
  });

  it("stores text that the built-in font lacks, and uses the picture of it", async () => {
    const saved = await fill(await makeForm(), { "person.name": { answer: "ঢাকা", pictures: [0] } }, {}, [PIXEL]);
    expect((await answersIn(saved))["person.name"]).toBe("ঢাকা");
    const look = lookOf(widgetOf(await PDFDocument.load(saved), "person.name")) as PDFRawStream;
    expect(drawing(look)).toContain("/Picture Do");
    expect(await reasonOf(fill(await makeForm(), { "person.name": "ঢাকা" }))).toBe("range");
  });

  it("fills in all places of a field, also hidden ones", async () => {
    const source = await edit((doc) => {
      doc.getForm().getField("born").acroField.dict.set(name("T"), PDFString.of("city"));
      const [, second] = annotationsOf(doc.getPage(0)).filter(({ dict }) => rectOf(dict)![0] >= 299);
      second.dict.set(name("F"), PDFNumber.of(2));
    });
    const saved = await PDFDocument.load(await fill(source, { city: "Oslo" }));
    const drawn = annotationsOf(saved.getPage(0)).filter(({ dict }) => {
      const look = dict.lookupMaybe(name("AP"), PDFDict)?.lookup(name("N"));
      return look instanceof PDFRawStream && drawing(look).includes("(Oslo)");
    });
    expect(drawn).toHaveLength(2);
  });

  it("draws boxes that have no picture of their own", async () => {
    const source = await edit((doc) => widgetOf(doc, "agree").delete(name("AP")));
    const saved = await fill(source, { agree: "Yes" });
    expect((await answersIn(saved)).agree).toBe("Yes");
    expect(lookOf(widgetOf(await PDFDocument.load(saved), "agree"))).toBeInstanceOf(PDFDict);
  });

  it("puts a signature inside its field, without signing the field", async () => {
    const saved = await fill(await makeForm(), { sign: { answer: "", pictures: [0] } }, {}, [PIXEL]);
    const doc = await PDFDocument.load(saved);
    const stamps = annotationsOf(doc.getPage(1)).filter(({ dict }) => !isWidget(dict));
    expect(stamps).toHaveLength(1);
    const [left, bottom, right, top] = rectOf(stamps[0].dict)!;
    // A square picture in a field of 200 x 50.
    expect([left, bottom, right, top].map(Math.round)).toEqual([125, 500, 175, 550]);
    expect((await readForm(saved)).signed).toBe(false);
  });

  it("removes what would show the old answers, or stop the file from being changed", async () => {
    const source = await edit((doc) => {
      doc.getForm().acroForm.dict.set(name("XFA"), PDFString.of("<xdp/>"));
      doc.catalog.set(name("Perms"), doc.context.obj({ UR3: {}, DocMDP: {} }));
    });
    const { catalog } = await PDFDocument.load(await fill(source, { city: "Oslo" }));
    expect(catalog.lookup(name("AcroForm"), PDFDict).has(name("XFA"))).toBe(false);
    expect(catalog.lookup(name("Perms"), PDFDict).keys()).toEqual([name("DocMDP")]);
  });

  it.each<[string, Wanted]>([
    ["an unknown field", { nothing: "x" }],
    ["a read-only field", { reference: "x" }],
    ["too many characters", { code: "1234567" }],
    ["an unknown option", { country: "Mars" }],
    ["an unknown list option", { days: ["Mon", "Sun"] }],
    ["an unknown box", { size: "77" }],
    ["the wrong kind of answer", { city: ["a"] }],
    ["a signature without a picture", { sign: "x" }],
    ["a picture that is not there", { city: { answer: "x", pictures: [3] } }],
  ])("refuses %s", async (_, wanted) => {
    expect(await reasonOf(fill(await makeForm(), wanted))).toBe("range");
  });

  it("refuses damaged and protected files, and pictures that are not PNGs", async () => {
    expect(await reasonOf(fillForm(corruptPdf(), [], []))).toBe("invalid");
    expect(await reasonOf(fillForm(await makeEncryptedPdf(), [], []))).toBe("encrypted");
    expect(await reasonOf(fillForm(await makeForm(), [], [new Uint8Array(9)]))).toBe("image");
  });

  it("reports progress", async () => {
    const steps: string[] = [];
    await fill(await makeForm(), { city: "Oslo" }, { onProgress: (done, total) => steps.push(`${done}/${total}`) });
    expect(steps).toEqual(["1/3", "2/3", "3/3"]);
  });
});

describe("fillForm with lock", () => {
  it("turns the answers into page content and leaves no fields", async () => {
    const saved = await fill(await makeForm(), { "person.name": "Zoe", sign: { answer: "", pictures: [0] } }, { lock: true }, [PIXEL]);
    const doc = await PDFDocument.load(saved);
    expect(acroFormOf(doc)).toBeNull();
    for (const page of doc.getPages()) expect(annotationsOf(page)).toHaveLength(0);
    expect(pageDrawing(doc, 0)).toContain("(Zoe)");
    expect(pageDrawing(doc, 0)).toContain("(Dhaka)");
    expect(pageDrawing(doc, 1)).toContain(" Do");
  });

  it("keeps links and other annotations", async () => {
    const source = await edit((doc) => {
      doc.getPage(0).node.addAnnot(doc.context.register(doc.context.obj({ Type: "Annot", Subtype: "Link", Rect: [0, 0, 9, 9] })));
    });
    const doc = await PDFDocument.load(await fill(source, {}, { lock: true }));
    expect(annotationsOf(doc.getPage(0)).map(({ dict }) => dict.lookup(name("Subtype")))).toEqual([name("Link")]);
  });

  it("does not show hidden answers", async () => {
    const source = await edit((doc) => widgetOf(doc, "city").set(name("F"), PDFNumber.of(2)));
    const doc = await PDFDocument.load(await fill(source, { "person.name": "Zoe" }, { lock: true }));
    expect(pageDrawing(doc, 0)).not.toContain("(Dhaka)");
  });

  it("can draw read-only answers that had no picture", async () => {
    const source = await edit((doc) => {
      widgetOf(doc, "reference").delete(name("AP"));
      doc.getForm().acroForm.dict.set(name("NeedAppearances"), PDFBool.True);
    });
    const doc = await PDFDocument.load(await fill(source, { reference: "REF-1" }, { lock: true }));
    expect(pageDrawing(doc, 0)).toContain("(REF-1)");
  });

  it("scales and moves pictures into their place, and skips broken ones", async () => {
    const source = await edit((doc) => {
      const look = lookOf(widgetOf(doc, "city")) as PDFRawStream;
      look.dict.set(name("BBox"), doc.context.obj([10, 10, 110, 20]));
      look.dict.set(name("Matrix"), doc.context.obj([1, 0, 0, 1, 5, 5]));
      widgetOf(doc, "city").set(name("Rect"), doc.context.obj([50, 650, 250, 670]));
      widgetOf(doc, "country").set(name("AP"), PDFName.of("Broken"));
      (lookOf(widgetOf(doc, "days")) as PDFRawStream).dict.set(name("BBox"), doc.context.obj([0, 0, 0, 0]));
    });
    const doc = await PDFDocument.load(await fill(source, {}, { lock: true }));
    const contents = doc.getPage(0).node.Contents() as PDFArray;
    const text = contents.asArray().map((_, i) => drawing(contents.lookup(i))).join("\n");
    // 100 x 10 at (15, 15) becomes 200 x 20 at (50, 650).
    expect(text).toContain("2 0 0 2 20 620 cm");
  });
});
