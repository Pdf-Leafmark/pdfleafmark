import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { PDFDocument, PDFRawStream, decodePDFRawStream, degrees } from "pdf-lib";
import { corruptPdfFile, pdfFile, watchConsole } from "./fixtures";
import { guardNetwork } from "./network-guard";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const radio = (page: Page, name: string) => page.getByRole("radio", { name, exact: true });
const field = (page: Page, name: string) => page.getByRole("textbox", { name, exact: true });
const slider = (page: Page, name: string) => page.getByRole("slider", { name, exact: true });
const header = (page: Page, number: number) => page.getByRole("button", { name: new RegExp(`^Section ${number}`) });
const shown = (page: Page) => page.getByTestId("page-number").locator("text");

async function open(page: Page, pages = 4) {
  await page.goto("/add-page-numbers/");
  await page.locator('input[type="file"]').setInputFiles(pdfFile("report.pdf", pages));
  await expect(shown(page)).toHaveText("1");
}

/** Saves, downloads, and returns the new PDF. */
async function saveAndRead(page: Page) {
  await button(page, "Save PDF").click();
  await expect(page.getByText("Your PDF is ready")).toBeVisible();
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download report-numbered.pdf" }).click();
  const file = await downloadPromise;
  expect(file.suggestedFilename()).toBe("report-numbered.pdf");
  return PDFDocument.load(new Uint8Array(await readFile((await file.path())!)));
}

/** The number on each page, or null. */
function numbers(doc: PDFDocument): (string | null)[] {
  return doc.getPages().map((page) => {
    const contents = page.node.Contents();
    if (!contents || !("size" in contents)) return null;
    const last = contents.lookup(contents.size() - 1, PDFRawStream);
    const code = Buffer.from(decodePDFRawStream(last).decode()).toString("latin1");
    const hex = code.includes("/Artifact BMC") ? /<([0-9A-F]+)> Tj/i.exec(code) : null;
    return hex && Buffer.from(hex[1], "hex").toString("latin1");
  });
}

test.describe("add page numbers", () => {
  test("numbers every page, privately and without console errors", async ({ page, baseURL }) => {
    const guard = guardNetwork(page, new URL(baseURL!).origin);
    const consoleErrors = await watchConsole(page);
    await open(page);
    await expect(page.getByText("4 of 4 pages will be numbered")).toBeVisible();
    await radio(page, "Custom").check();
    await field(page, "Custom text").fill("Secret {n}/{total}");
    await expect(shown(page)).toHaveText("Secret 1/4");
    expect(numbers(await saveAndRead(page))).toEqual(["Secret 1/4", "Secret 2/4", "Secret 3/4", "Secret 4/4"]);

    await page.waitForLoadState("networkidle");
    expect(guard.leaks(["Secret", "report"])).toEqual([]);
    expect(consoleErrors).toEqual([]);

    await button(page, "Keep editing").click();
    await expect(field(page, "Custom text")).toHaveValue("Secret {n}/{total}");
  });

  test("a preface and chapters get their own numbering", async ({ page }) => {
    await open(page, 6);
    await field(page, "Pages").fill("2-3");
    await page.getByRole("combobox", { name: "Number style" }).selectOption("i, ii, iii");
    await page.getByRole("combobox", { name: "Font" }).selectOption("Times");
    await expect(page.getByText("2 of 6 pages will be numbered")).toBeVisible();

    await button(page, "Add section").click();
    await expect(field(page, "Pages")).toBeFocused();
    await expect(button(page, "Save PDF")).toBeDisabled();
    await expect(header(page, 1)).toHaveAttribute("aria-expanded", "false");
    await field(page, "Pages").fill("3-");
    await expect(header(page, 2)).toContainText("Page 3 is already in section 1.");
    await field(page, "Pages").fill("4-");
    // The look is copied from the section before.
    await expect(page.getByRole("combobox", { name: "Font" })).toHaveValue("Times");
    await page.getByRole("combobox", { name: "Number style" }).selectOption("1, 2, 3");
    await radio(page, "Page 1 of 10").check();

    await header(page, 1).click();
    await expect(page.getByText('Section 1: "i"')).toBeVisible();
    await expect(page.getByText("Page 2 of 6")).toBeVisible();
    expect(numbers(await saveAndRead(page))).toEqual([null, "i", "ii", "Page 1 of 3", "Page 2 of 3", "Page 3 of 3"]);
  });

  test("a section can be folded away and removed", async ({ page }) => {
    await open(page);
    await expect(button(page, "Remove section 1")).toHaveCount(0);
    await header(page, 1).click();
    await expect(field(page, "Pages")).toHaveCount(0);
    await header(page, 1).click();
    await field(page, "Pages").fill("1-2");
    await button(page, "Add section").click();
    await button(page, "Remove section 2").click();
    await expect(button(page, "Add section")).toBeFocused();
    await expect(header(page, 2)).toHaveCount(0);
    await expect(field(page, "Pages")).toHaveValue("1-2");
    expect(numbers(await saveAndRead(page))).toEqual(["1", "2", null, null]);
  });

  test("position, mirror, start number and white background", async ({ page }) => {
    await open(page);
    const mirror = page.getByRole("checkbox", { name: "Mirror for double-sided printing" });
    await expect(mirror).toBeDisabled();
    await button(page, "Top right").click();
    await expect(button(page, "Top right")).toHaveAttribute("aria-pressed", "true");
    await mirror.check();
    const x = async () => Number(await shown(page).getAttribute("x"));
    expect(await x()).toBeGreaterThan(500);
    expect(Number(await shown(page).getAttribute("y"))).toBeLessThan(60);
    await button(page, "Next page").click();
    await expect.poll(x).toBeLessThan(60);

    await field(page, "Start at").fill("0");
    await expect(page.getByText("Use a whole number from 1 to 9999.", { exact: true })).toBeVisible();
    await expect(button(page, "Save PDF")).toBeDisabled();
    await field(page, "Start at").fill("20");
    await expect(shown(page)).toHaveText("21");
    await page.getByRole("checkbox", { name: "White background" }).check();
    await expect(page.getByTestId("page-number").locator("rect")).toHaveCount(1);
    expect(numbers(await saveAndRead(page))).toEqual(["20", "21", "22", "23"]);
  });

  test("custom text needs {n} and Western letters", async ({ page }) => {
    await open(page, 1);
    await radio(page, "Custom").check();
    await field(page, "Custom text").fill("Draft");
    await expect(page.getByText("Add {n} where the page number should go.", { exact: true })).toBeVisible();
    await expect(page.getByText("Fix the marked setting first")).toBeVisible();
    await field(page, "Custom text").fill("পৃষ্ঠা {n}");
    await expect(page.getByText("Only Western letters can be used here. Remove the other letters.", { exact: true })).toBeVisible();
    await expect(button(page, "Save PDF")).toBeDisabled();
  });

  test("the saved page looks like the preview, also when rotated and cropped", async ({ page }) => {
    const doc = await PDFDocument.create();
    const sheet = doc.addPage([500, 700]);
    sheet.setCropBox(50, 100, 400, 500);
    sheet.setRotation(degrees(90));
    const source = { name: "report.pdf", mimeType: "application/pdf", buffer: Buffer.from(await doc.save()) };
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/add-page-numbers/");
    await page.locator('input[type="file"]').setInputFiles(source);
    await slider(page, "Size").fill("36");
    await button(page, "Bottom right").click();
    await radio(page, "Page 1 of 10").check();
    await expect(shown(page)).toHaveText("Page 1 of 1");
    const expected = await shown(page).evaluate((el) => {
      const text = el as SVGTextElement;
      return [text.x.baseVal[0].value / 500, text.y.baseVal[0].value / 400, (text.x.baseVal[0].value + text.getComputedTextLength()) / 500];
    });
    const saved = Buffer.from(await (await saveAndRead(page)).save());

    // Opens the result again: its page picture now contains the number. Finds the dark pixels.
    await button(page, "Start over").click();
    await page.locator('input[type="file"]').setInputFiles({ ...source, buffer: saved });
    // The tool adds its own small number at the bottom centre, but not to the picture.
    const picture = page.getByRole("group", { name: "Page preview" }).locator("svg svg > image");
    await expect(picture).toHaveAttribute("href", /^blob:/);
    const ink = await picture.evaluate(async (el) => {
      const image = new Image();
      image.src = el.getAttribute("href")!;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const context = canvas.getContext("2d")!;
      context.drawImage(image, 0, 0);
      const { data, width, height } = context.getImageData(0, 0, canvas.width, canvas.height);
      const found = { left: 1, right: 0, top: 1, bottom: 0 };
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          if (data[(y * width + x) * 4] > 128) continue;
          found.left = Math.min(found.left, x / width);
          found.right = Math.max(found.right, x / width);
          found.top = Math.min(found.top, y / height);
          found.bottom = Math.max(found.bottom, y / height);
        }
      }
      return found;
    });
    const [left, line, right] = expected;
    expect(Math.abs(ink.left - left)).toBeLessThan(0.02);
    expect(Math.abs(ink.right - right)).toBeLessThan(0.02);
    // "g" goes a little below the line, and capitals are 0.72 x 36 points high.
    expect(ink.bottom).toBeGreaterThan(line);
    expect(ink.bottom).toBeLessThan(line + 0.03);
    expect(Math.abs(ink.top - (line - 26 / 400))).toBeLessThan(0.02);
  });

  test("cancelling a save keeps the settings", async ({ page }) => {
    await open(page, 1);
    await button(page, "Top left").click();
    // Hold back the page number code and worker, so saving stays running until it is cancelled.
    await page.route("**/_next/static/**", () => {});
    await button(page, "Save PDF").click();
    await expect(page.getByRole("progressbar")).toBeVisible();
    await button(page, "Cancel").click();
    await expect(button(page, "Top left")).toHaveAttribute("aria-pressed", "true");
  });

  test("files that can't be used show clear errors", async ({ page }) => {
    await page.goto("/add-page-numbers/");
    const input = page.locator('input[type="file"]');
    await input.setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hello") });
    await expect(page.getByText("notes.txt is not a PDF. Choose a file that ends in .pdf.")).toBeVisible();
    await input.setInputFiles(corruptPdfFile("broken.pdf"));
    await expect(page.getByText("This file can't be read. It may be damaged. Choose a different file.")).toBeVisible();
  });

  test("works with the keyboard", async ({ page }) => {
    await open(page, 2);
    await button(page, "Bottom left").focus();
    await page.keyboard.press("Enter");
    await expect(button(page, "Bottom left")).toHaveAttribute("aria-pressed", "true");
    await header(page, 1).focus();
    await page.keyboard.press("Enter");
    await expect(header(page, 1)).toHaveAttribute("aria-expanded", "false");
    await button(page, "Add section").focus();
    await page.keyboard.press("Enter");
    await expect(field(page, "Pages")).toBeFocused();
  });

  test("fits a phone screen, with a close-up that stays in view", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await open(page, 2);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    const preview = page.getByRole("group", { name: "Page preview" });
    const above = (await preview.boundingBox())!;
    expect(above.y + above.height).toBeLessThan((await button(page, "Top left").boundingBox())!.y);
    const height = async () => (await shown(page).boundingBox())!.height;
    const close = await height();
    await button(page, "Full page").click();
    await expect(button(page, "Close-up")).toBeVisible();
    expect(await height()).toBeLessThan(close * 0.7);
    await button(page, "Close-up").click();
    await button(page, "Add section").scrollIntoViewIfNeeded();
    await expect(preview).toBeInViewport();
  });
});
