import { PDFArray, PDFBool, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNumber, PDFString } from "pdf-lib";
import { describe, expect, it } from "vitest";
import type { FormField } from "@/lib/form/fields";
import { FormError, dateFormatOf, readForm, textLook, type FormData } from "./form-fields";
import { corruptPdf, makeEncryptedPdf, makeForm, makePdf, name, notAPdf } from "./test-fixtures";

const field = ({ fields }: FormData, wanted: string): FormField => {
  const match = fields.find((one) => one.name === wanted);
  if (!match) throw new Error(`No field ${wanted}`);
  return match;
};
const answer = (form: FormData, wanted: string) => form.answers[field(form, wanted).id];
const reasonOf = (bytes: Uint8Array) =>
  readForm(bytes).then(
    () => "read",
    (error: unknown) => (error instanceof FormError ? error.reason : error),
  );
const dictOf = (doc: PDFDocument, wanted: string) => doc.getForm().getField(wanted).acroField.dict;

describe("readForm", () => {
  it("finds every type of field with its settings", async () => {
    const form = await readForm(await makeForm());
    expect(form.fields.map(({ name: n, type }) => [n, type])).toEqual([
      ["person.name", "text"], ["city", "text"], ["code", "text"], ["born", "text"], ["notes", "text"], ["reference", "text"],
      ["agree", "check"], ["size", "radio"], ["country", "dropdown"], ["days", "list"], ["sign", "signature"],
    ]);
    expect(field(form, "person.name")).toMatchObject({ label: "Full name", required: true, readOnly: false, multiline: false });
    expect(field(form, "code")).toMatchObject({ label: "code", comb: true, maxLength: 6 });
    expect(field(form, "born")).toMatchObject({ dateFormat: "dd/mm/yyyy" });
    expect(field(form, "notes")).toMatchObject({ multiline: true, comb: false });
    expect(field(form, "reference")).toMatchObject({ readOnly: true });
    expect(field(form, "country")).toMatchObject({ options: [{ value: "Bangladesh", label: "Bangladesh" }, { value: "Chile", label: "Chile" }] });
    expect(field(form, "days")).toMatchObject({ multiple: true });
    expect(field(form, "sign")).toMatchObject({ signed: false });
    expect(form).toMatchObject({ calculated: false, signed: false });
    expect(form.pages).toEqual([{ width: 600, height: 800 }, { width: 600, height: 800 }]);
  });

  it("reads the answers that are already there", async () => {
    const form = await readForm(
      await makeForm({
        edit: (doc) => {
          const pdf = doc.getForm();
          pdf.getCheckBox("agree").check();
          pdf.getRadioGroup("size").select("Large");
          pdf.getDropdown("country").select("Chile");
          pdf.getOptionList("days").select(["Mon", "Wed"]);
          pdf.getTextField("notes").setText("one\r\ntwo\rthree");
        },
      }),
    );
    expect(answer(form, "city")).toBe("Dhaka");
    expect(answer(form, "notes")).toBe("one\ntwo\nthree");
    expect(answer(form, "country")).toBe("Chile");
    expect(answer(form, "days")).toEqual(["Mon", "Wed"]);
    expect(answer(form, "person.name")).toBeUndefined();
    const [agree, size] = [field(form, "agree"), field(form, "size")];
    expect(form.answers[agree.id]).toBe(agree.widgets[0].option);
    expect(form.answers[size.id]).toBe(size.widgets[1].option);
    expect(size.widgets.map(({ optionLabel }) => optionLabel)).toEqual(["Small", "Large"]);
  });

  it.each([
    [0, { x: 50, y: 80, width: 200, height: 20 }],
    [90, { x: 700, y: 50, width: 20, height: 200 }],
    [180, { x: 350, y: 700, width: 200, height: 20 }],
    [270, { x: 80, y: 350, width: 20, height: 200 }],
  ] as const)("places fields on a page turned by %i degrees", async (rotate, expected) => {
    const form = await readForm(await makeForm({ rotate }));
    const { rect, page } = field(form, "person.name").widgets[0];
    expect(page).toBe(0);
    for (const side of ["x", "y", "width", "height"] as const) expect(Math.abs(rect[side] - expected[side])).toBeLessThanOrEqual(1);
    // The fields themselves say that their text is not turned, unlike the page.
    expect(field(form, "person.name").widgets[0].turned).toBe(rotate === 0 ? undefined : 360 - rotate);
  });

  it("measures from the visible part of a cropped page", async () => {
    const form = await readForm(await makeForm({ edit: (doc) => doc.getPage(0).setCropBox(40, 100, 500, 650) }));
    const { rect } = field(form, "person.name").widgets[0];
    expect(Math.abs(rect.x - 10)).toBeLessThanOrEqual(1);
    expect(Math.abs(rect.y - 30)).toBeLessThanOrEqual(1);
    expect(form.pages[0]).toEqual({ width: 500, height: 650 });
  });

  it("leaves hidden fields out, and lists the ones that the page covers", async () => {
    const all = await readForm(await makeForm());
    const form = await readForm(
      await makeForm({ edit: (doc) => dictOf(doc, "city").lookup(name("Kids"), PDFArray).lookup(0, PDFDict).set(name("F"), PDFNumber.of(2)) }),
    );
    expect(form.fields.some(({ name: n }) => n === "city")).toBe(false);
    expect(form.covered).toHaveLength(all.covered.length - 1);
    // 5 text fields, a checkbox, 2 radio buttons, a dropdown and a list. Not the read-only or the signature field.
    expect(all.covered).toHaveLength(10);
    expect(all.covered.every((id) => /^\d+R$/.test(id))).toBe(true);
  });

  it("lets calculated fields be filled in, even read-only ones", async () => {
    const form = await readForm(
      await makeForm({
        edit: (doc) => {
          const ref = doc.context.getObjectRef(dictOf(doc, "reference"))!;
          doc.getForm().acroForm.dict.set(name("CO"), doc.context.obj([ref]));
        },
      }),
    );
    expect(form.calculated).toBe(true);
    expect(field(form, "reference").readOnly).toBe(false);
  });

  it("joins fields with the same name, and finds ones that the form's list misses", async () => {
    const bytes = await makeForm({
      edit: (doc) => {
        dictOf(doc, "born").set(name("T"), PDFString.of("city"));
        doc.getForm().acroForm.dict.set(name("Fields"), doc.context.obj([]));
      },
    });
    const form = await readForm(bytes);
    expect(form.fields.filter(({ name: n }) => n === "city")).toHaveLength(1);
    expect(field(form, "city").widgets).toHaveLength(2);
  });

  it("sees a certificate-based signature and answers without a picture", async () => {
    const form = await readForm(
      await makeForm({
        edit: (doc) => {
          dictOf(doc, "sign").set(name("V"), doc.context.obj({ Type: "Sig" }));
          doc.getForm().acroForm.dict.set(name("NeedAppearances"), PDFBool.True);
        },
      }),
    );
    expect(form.signed).toBe(true);
    expect(field(form, "sign")).toMatchObject({ signed: true });
    expect(field(form, "city").undrawn).toBe(true);
    expect(field(form, "born").undrawn).toBe(false);
  });

  it("survives parents that go in circles and broken entries", async () => {
    const bytes = await makeForm({
      edit: (doc) => {
        const kid = dictOf(doc, "city").lookup(name("Kids"), PDFArray).lookup(0, PDFDict);
        const loop = doc.context.obj({});
        loop.set(name("Parent"), doc.context.register(loop));
        kid.set(name("Parent"), loop);
        dictOf(doc, "country").set(name("Opt"), doc.context.obj([1, [], [PDFHexString.of("zz")]]));
        dictOf(doc, "code").set(name("MaxLen"), PDFNumber.of(-3));
        doc.getPage(1).node.set(name("Annots"), doc.context.obj([...doc.getPage(1).node.Annots()!.asArray(), 7]));
      },
    });
    const form = await readForm(bytes);
    expect(field(form, "code")).toMatchObject({ maxLength: null, comb: false });
    expect(form.fields.length).toBeGreaterThan(8);
  });

  it("says why there is nothing to fill in", async () => {
    expect(await reasonOf(await makePdf([{ width: 300 }]))).toBe("no-fields");
    expect(await reasonOf(corruptPdf())).toBe("invalid");
    expect(await reasonOf(notAPdf())).toBe("invalid");
    expect(await reasonOf(await makeEncryptedPdf())).toBe("encrypted");
    const xfa = await PDFDocument.create();
    xfa.addPage();
    xfa.catalog.set(name("AcroForm"), xfa.context.obj({ Fields: [], XFA: PDFString.of("<xdp/>") }));
    expect(await reasonOf(await xfa.save())).toBe("xfa");
    const locked = await makeForm({ edit: (doc) => doc.getForm().getFields().forEach((one) => one.enableReadOnly()) });
    expect(await reasonOf(locked)).toBe("no-fields");
  });

  it("refuses an unreasonable number of fields", async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage();
    const widget = { Subtype: "Widget", FT: "Tx", Rect: [0, 0, 9, 9] };
    page.node.set(PDFName.of("Annots"), doc.context.obj(Array.from({ length: 10_001 }, () => widget)));
    expect(await reasonOf(await doc.save())).toBe("too-many");
  });
});

describe("textLook", () => {
  it.each([
    ["/Helv 10 Tf 0 g", 10, "#000000"],
    ["0 0 1 rg /F1 0 Tf", null, "#0000ff"],
    ["/Helv 8.5 Tf 0 1 1 0 k", 8.5, "#ff0000"],
    ["/Helv 9999 Tf", 200, "#000000"],
    ["", null, "#000000"],
    ["/Helv -4 Tf 9 9 9 rg", null, "#ffffff"],
    ["0.5 g/Helv 12 Tf", 12, "#808080"],
    ["1 0 rg /Helv 12 Tf", 12, "#000000"],
    ["x 0 0 rg Tf", null, "#000000"],
  ])("reads %j", (look, fontSize, color) => {
    expect(textLook(look)).toEqual({ fontSize, color });
  });

  it.each(["1", "1 ", " "])("is quick with a hostile look that repeats %j", (part) => {
    expect(textLook(part.repeat(400_000))).toEqual({ fontSize: null, color: "#000000" });
  });
});

describe("dateFormatOf", () => {
  it.each([
    ['AFDate_FormatEx("mm/dd/yyyy");', "mm/dd/yyyy"],
    ["AFDate_KeystrokeEx('d mmm yyyy')", "d mmm yyyy"],
    ["AFDate_Format(2);", "mm/dd/yy"],
    ["AFDate_Format(99);", null],
    ['AFNumber_Format(2, 0, 0, 0, "", true);', null],
    ['app.alert(1); AFDate_FormatEx("d")', null],
    ['AFDate_FormatEx("<b>")', null],
    ["", null],
  ])("reads %j without running it", (script, format) => {
    expect(dateFormatOf(script)).toBe(format);
  });
});
