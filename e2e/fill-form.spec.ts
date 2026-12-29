import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { PDFDocument, PDFName, PDFString } from "pdf-lib";
import { makeForm, protectPdf, type FormFixtureOptions } from "../lib/pdf/test-fixtures";
import { corruptPdfFile, makePdf, pdfFile, watchConsole } from "./fixtures";
import { guardNetwork } from "./network-guard";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const field = (page: Page, label: string) => page.getByLabel(label, { exact: true });
const sheet = (page: Page) => page.getByTestId("form-sheet");
const answersFile = (page: Page) => page.getByTestId("answers-file");

const asFile = (bytes: Uint8Array, name = "form.pdf") => ({ name, mimeType: "application/pdf", buffer: Buffer.from(bytes) });
const jsonFile = (content: string) => ({ name: "answers.json", mimeType: "application/json", buffer: Buffer.from(content) });

async function choose(page: Page, bytes: Uint8Array) {
  await page.goto("/fill-pdf-form/");
  await page.locator('input[type="file"]').first().setInputFiles(asFile(bytes));
}

async function open(page: Page, options?: FormFixtureOptions) {
  await choose(page, await makeForm(options));
  await expect(sheet(page)).toBeVisible();
}

const nextPage = (page: Page) => page.getByRole("button", { name: /next page/i }).click();

async function download(page: Page, press: () => Promise<void>) {
  const wait = page.waitForEvent("download");
  await press();
  const file = await wait;
  return { name: file.suggestedFilename(), bytes: new Uint8Array(await readFile((await file.path())!)) };
}

/** Saves, downloads, and returns the new PDF's bytes. */
async function save(page: Page) {
  await button(page, "Save PDF").click();
  await expect(page.getByText("Your PDF is ready")).toBeVisible();
  return (await download(page, () => page.getByRole("link", { name: "Download form-filled.pdf" }).click())).bytes;
}

async function addSignature(page: Page) {
  await page.getByRole("button", { name: "sign: add signature" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByText("Type", { exact: true }).click();
  await dialog.getByRole("textbox", { name: "Your name" }).fill("Zoe Private");
  await dialog.getByRole("button", { name: /^use/i }).click();
  await expect(dialog).toBeHidden();
}

test.describe("fill form", () => {
  test("fills in every type of field and saves a copy that can be changed again", async ({ page, baseURL }) => {
    const consoleErrors = await watchConsole(page);
    const guard = guardNetwork(page, new URL(baseURL!).origin);
    await open(page);
    await expect(page.getByText("2 pages · 10 fields")).toBeVisible();
    await expect(field(page, "city")).toHaveValue("Dhaka");

    await field(page, "Full name").fill("ঢাকা Private");
    await field(page, "code").fill("AB12");
    await field(page, "notes").fill("Private one\nPrivate two");
    await field(page, "agree").check();
    await field(page, "size: Large").check();
    await nextPage(page);
    await field(page, "country").selectOption("Chile");
    await field(page, "days").selectOption(["Mon", "Wed"]);
    await addSignature(page);
    const bytes = await save(page);

    const doc = await PDFDocument.load(bytes);
    const form = doc.getForm();
    expect(form.getTextField("person.name").getText()).toBe("ঢাকা Private");
    expect(form.getTextField("code").getText()).toBe("AB12");
    expect(form.getTextField("notes").getText()).toBe("Private one\nPrivate two");
    expect(form.getCheckBox("agree").isChecked()).toBe(true);
    expect(form.getRadioGroup("size").getSelected()).toBe("Large");
    expect(form.getDropdown("country").getSelected()).toEqual(["Chile"]);
    expect(form.getOptionList("days").getSelected()).toEqual(["Mon", "Wed"]);
    expect(form.getTextField("city").getText()).toBe("Dhaka");

    // The copy opens again with its answers.
    await choose(page, bytes);
    await expect(field(page, "Full name")).toHaveValue("ঢাকা Private");
    await expect(field(page, "size: Large")).toBeChecked();

    expect(guard.leaks(["Private", "ঢাকা", "person.name", "Full name", "form.pdf", "form-filled"])).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test("locks the answers", async ({ page }) => {
    await open(page);
    await field(page, "Full name").fill("Zoe");
    await nextPage(page);
    await addSignature(page);
    await page.getByLabel(/^Lock the answers/).check();
    const doc = await PDFDocument.load(await save(page));
    expect(doc.catalog.has(PDFName.of("AcroForm"))).toBe(false);
    for (const sheetOf of doc.getPages()) expect(sheetOf.node.Annots()?.size() ?? 0).toBe(0);
  });

  test("moves through all pages with the keyboard", async ({ page, browserName }) => {
    await open(page);
    await button(page, "Start").click();
    await expect(field(page, "Full name")).toBeFocused();
    await page.keyboard.type("Zoe");
    await page.keyboard.press("Tab");
    await expect(field(page, "born")).toBeFocused();
    await button(page, "Previous").click();
    await expect(field(page, "Full name")).toBeFocused();
    // Safari leaves boxes out of the Tab order unless the visitor turns that on.
    if (browserName === "webkit") return;
    await field(page, "size: Small").focus();
    await page.keyboard.press("Space");
    await page.keyboard.press("Tab");
    await expect(field(page, "country")).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(field(page, "size: Small")).toBeFocused();
  });

  test("undoes, redoes and clears", async ({ page }) => {
    await open(page);
    await field(page, "city").fill("Oslo");
    await field(page, "agree").check();
    await button(page, "Undo").click();
    await expect(field(page, "agree")).not.toBeChecked();
    await button(page, "Undo").click();
    await expect(field(page, "city")).toHaveValue("Dhaka");
    await button(page, "Redo").click();
    await expect(field(page, "city")).toHaveValue("Oslo");
    await button(page, "Clear all").click();
    await expect(field(page, "city")).toHaveValue("");
    await button(page, "Undo").click();
    await expect(field(page, "city")).toHaveValue("Oslo");
  });

  test("writes today's date the way the form asks for it", async ({ page }) => {
    await page.clock.setFixedTime(new Date("2027-03-09T12:00:00"));
    await open(page);
    await field(page, "born").click();
    await button(page, "Today").click();
    await expect(field(page, "born")).toHaveValue("09/03/2027");
  });

  test("warns about empty required fields, but saves anyway", async ({ page }) => {
    await open(page, { edit: (doc) => doc.getForm().getTextField("born").enableRequired() });
    await button(page, "Save PDF").click();
    await expect(page.getByText("2 required fields are empty")).toBeVisible();
    await button(page, "Go to the first one").click();
    await expect(field(page, "Full name")).toBeFocused();
    await button(page, "Save PDF").click();
    await button(page, "Save anyway").click();
    await expect(page.getByText("Your PDF is ready")).toBeVisible();
    await button(page, "Keep editing").click();
    await expect(field(page, "city")).toHaveValue("Dhaka");
  });

  test("exports answers and imports them again", async ({ page, baseURL }) => {
    const guard = guardNetwork(page, new URL(baseURL!).origin);
    await open(page);
    await field(page, "Full name").fill("Zoe Private");
    await field(page, "size: Large").check();
    await page.getByText("Answers file", { exact: true }).click();
    const { name, bytes } = await download(page, () => button(page, "Export").click());
    expect(name).toBe("form-answers.json");
    const content = new TextDecoder().decode(bytes);
    expect(content).not.toContain("REF-1");

    await open(page);
    await page.getByText("Answers file", { exact: true }).click();
    await answersFile(page).setInputFiles(jsonFile(content));
    await expect(field(page, "Full name")).toHaveValue("Zoe Private");
    await expect(field(page, "size: Large")).toBeChecked();
    await expect(page.getByText("3 answers filled in.").first()).toBeVisible();
    await button(page, "Undo").click();
    await expect(field(page, "Full name")).toHaveValue("");

    const other = JSON.parse(content) as { answers: object[] };
    other.answers.push({ name: "other", type: "text", value: "<img src=x>" });
    await answersFile(page).setInputFiles(jsonFile(JSON.stringify(other)));
    await expect(page.getByText(/^3 of 4 answers filled in/).first()).toBeVisible();
    await answersFile(page).setInputFiles(jsonFile("{}"));
    await expect(page.getByText(/is not an answers file/)).toBeVisible();

    expect(guard.leaks(["Private", "person.name", "form-answers"])).toEqual([]);
    expect(await page.evaluate(() => localStorage.length + sessionStorage.length)).toBe(0);
  });

  test("leaves the form's own fields out of the picture of the page", async ({ page }) => {
    // The same page, with and without an old answer, must look the same under the inputs.
    const picture = async (text: string) => {
      await open(page, { edit: (doc) => {
        doc.getForm().getTextField("city").setText(text);
        doc.getForm().updateFieldAppearances();
      } });
      return sheet(page).locator("img").first().evaluate(async (img: HTMLImageElement) => {
        await img.decode();
        const canvas = Object.assign(document.createElement("canvas"), { width: img.naturalWidth, height: img.naturalHeight });
        const context = canvas.getContext("2d")!;
        context.drawImage(img, 0, 0);
        const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
        let dark = 0;
        for (let i = 0; i < data.length; i += 4) if (data[i] < 128) dark += 1;
        return dark;
      });
    };
    const [empty, filled] = [await picture(""), await picture("MMMMMMMM")];
    expect(filled).toBe(empty);
    // The read-only field is still part of the page.
    expect(empty).toBeGreaterThan(0);
  });

  test("shows notices for calculated and signed forms", async ({ page }) => {
    await open(page, {
      edit: (doc) => {
        const { dict } = doc.getForm().getField("sign").acroField;
        dict.set(PDFName.of("V"), doc.context.obj({ Type: "Sig" }));
        const form = doc.getForm();
        const ref = doc.context.getObjectRef(form.getField("reference").acroField.dict)!;
        form.acroForm.dict.set(PDFName.of("CO"), doc.context.obj([ref]));
      },
    });
    await expect(page.getByText(/are meant to be calculated/)).toBeVisible();
    await expect(page.getByText(/already has a digital signature/)).toBeVisible();
    await expect(field(page, "reference")).toBeEditable();
  });

  test("cancels saving and keeps the answers", async ({ page }) => {
    // A worker that never answers keeps the save going until it is cancelled.
    await page.addInitScript(() => {
      const send = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function (this: Worker, message: { type?: string }, ...rest: unknown[]) {
        if (message?.type === "fill") return;
        (send as (...args: unknown[]) => void).call(this, message, ...rest);
      } as typeof send;
    });
    await open(page);
    await field(page, "Full name").fill("Zoe");
    await button(page, "Save PDF").click();
    await expect(page.getByRole("progressbar")).toBeVisible();
    await button(page, "Cancel").click();
    await expect(field(page, "Full name")).toHaveValue("Zoe");
  });

  test("explains files that can't be filled in", async ({ page }) => {
    await page.goto("/fill-pdf-form/");
    const input = page.locator('input[type="file"]').first();
    const again = () => page.getByRole("button", { name: "Choose a different file" }).click();

    await input.setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hello") });
    await expect(page.getByRole("alert").first()).toBeVisible();

    await input.setInputFiles(pdfFile("plain.pdf"));
    await expect(page.getByText("This PDF has no fillable fields")).toBeVisible();
    await expect(page.getByRole("link", { name: "Go to Annotate PDF" })).toBeVisible();
    await again();

    await input.setInputFiles(corruptPdfFile("broken.pdf"));
    await expect(page.getByText(/can't be read/)).toBeVisible();
    await again();

    await input.setInputFiles(asFile(await protectPdf(makePdf("SECRET"), { password: "tulip" }), "locked.pdf"));
    await expect(page.getByText(/password protected/)).toBeVisible();
    await again();

    const xfa = await PDFDocument.create();
    xfa.addPage();
    xfa.catalog.set(PDFName.of("AcroForm"), xfa.context.obj({ Fields: [], XFA: PDFString.of("<xdp/>") }));
    await input.setInputFiles(asFile(await xfa.save()));
    await expect(page.getByText("This form only works in Adobe Acrobat")).toBeVisible();
  });
});
