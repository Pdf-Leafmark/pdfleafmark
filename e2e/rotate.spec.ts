import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { PDFDocument, degrees } from "pdf-lib";
import { corruptPdfFile, pdfFile, watchConsole } from "./fixtures";
import { guardNetwork } from "./network-guard";

/** Pages that look portrait, landscape, landscape (a sideways scan, turned by its own rotation) and portrait. */
async function mixedPdf() {
  const doc = await PDFDocument.create();
  doc.addPage([400, 600]);
  doc.addPage([600, 400]);
  doc.addPage([400, 600]).setRotation(degrees(90));
  doc.addPage([400, 600]);
  return { name: "scan.pdf", mimeType: "application/pdf", buffer: Buffer.from(await doc.save()) };
}

async function openMixed(page: Page) {
  await page.goto("/rotate-pdf/");
  await page.locator('input[type="file"]').setInputFiles(await mixedPdf());
  await expect(page.getByText("4 pages will turn")).toBeVisible();
}

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const pick = (page: Page, name: string) => page.getByRole("radio", { name, exact: true });

/** The number and turn under each tile, e.g. ["1 · 90°", "2"]. */
const captions = (page: Page) => ({
  toEqual: (expected: string[]) =>
    expect
      .poll(() => page.getByRole("list", { name: "Pages", exact: true }).locator("li p").allTextContents())
      .toEqual(expected),
});

/** Saves, downloads, and returns each page's rotation in the new file. */
async function saveAndRead(page: Page) {
  await button(page, "Save PDF").click();
  await expect(page.getByText("Your PDF is ready")).toBeVisible();
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download scan-rotated.pdf" }).click();
  const file = await downloadPromise;
  expect(file.suggestedFilename()).toBe("scan-rotated.pdf");
  const doc = await PDFDocument.load(new Uint8Array(await readFile((await file.path())!)));
  return doc.getPages().map((p) => p.getRotation().angle);
}

test.describe("rotate", () => {
  test("turns every page at once, privately and without console errors", async ({ page, baseURL }) => {
    const guard = guardNetwork(page, new URL(baseURL!).origin);
    const consoleErrors = await watchConsole(page);
    await openMixed(page);
    await expect(page.getByRole("img", { name: "Page 1", exact: true })).toHaveAttribute("src", /^blob:/);
    await expect(button(page, "Save PDF")).toBeDisabled();

    await button(page, "Rotate right").click();
    await captions(page).toEqual(["1 · 90°", "2 · 90°", "3 · 90°", "4 · 90°"]);
    expect(await saveAndRead(page)).toEqual([90, 90, 180, 90]);

    await page.waitForLoadState("networkidle");
    expect(guard.leaks()).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test("turns a single page with its own button, and Reset brings it back", async ({ page }) => {
    await openMixed(page);
    await button(page, "Rotate page 2").click();
    await button(page, "Rotate page 2").click();
    await captions(page).toEqual(["1", "2 · 180°", "3", "4"]);

    await button(page, "Reset").click();
    await captions(page).toEqual(["1", "2", "3", "4"]);
    await expect(button(page, "Save PDF")).toBeDisabled();

    await button(page, "Rotate page 4").click();
    expect(await saveAndRead(page)).toEqual([0, 0, 90, 90]);

    await button(page, "Keep editing").click();
    await captions(page).toEqual(["1", "2", "3", "4 · 90°"]);
  });

  test("odd and even pages", async ({ page }) => {
    await openMixed(page);
    await pick(page, "Odd").check();
    await expect(page.getByText("2 pages will turn")).toBeVisible();
    await button(page, "Rotate right").click();
    await pick(page, "Even").check();
    await button(page, "Rotate left").click();
    await captions(page).toEqual(["1 · 90°", "2 · 270°", "3 · 90°", "4 · 270°"]);
  });

  test("landscape and portrait pages stay chosen after a turn", async ({ page }) => {
    await openMixed(page);
    await pick(page, "Landscape").check();
    await expect(page.getByText("2 pages will turn")).toBeVisible();
    await button(page, "Rotate left").click();
    await captions(page).toEqual(["1", "2 · 270°", "3 · 270°", "4"]);
    // Both look portrait now, but can still be turned back.
    await button(page, "Rotate right").click();
    await captions(page).toEqual(["1", "2", "3", "4"]);

    await pick(page, "Portrait").check();
    await expect(page.getByText("2 pages will turn")).toBeVisible();
    await button(page, "Rotate right").click();
    await captions(page).toEqual(["1 · 90°", "2", "3", "4 · 90°"]);

    // Choosing again goes by how the pages look now.
    await pick(page, "Landscape").check();
    await expect(page.getByText("4 pages will turn")).toBeVisible();
  });

  test("a custom range, with a clear message when it is not valid", async ({ page }) => {
    await openMixed(page);
    await pick(page, "Custom range").check();
    await expect(button(page, "Rotate right")).toBeDisabled();
    const range = page.getByRole("textbox", { name: "Page range" });
    await range.fill("2-9");
    await expect(page.getByText("Page 9 doesn't exist. This PDF has 4 pages.")).toBeVisible();
    await expect(button(page, "Rotate right")).toBeDisabled();
    await range.fill("1, 3-");
    await button(page, "Rotate right").click();
    await captions(page).toEqual(["1 · 90°", "2", "3 · 90°", "4 · 90°"]);
  });

  test("works with the keyboard alone", async ({ page }) => {
    await openMixed(page);
    await pick(page, "All").focus();
    await page.keyboard.press("ArrowRight");
    await expect(pick(page, "Odd")).toBeChecked();
    await button(page, "Rotate left").focus();
    await page.keyboard.press("Enter");
    await captions(page).toEqual(["1 · 270°", "2", "3 · 270°", "4"]);
    await expect(page.getByText("2 pages rotated 90° left.")).toBeAttached();
  });

  test("cancelling a save keeps the changes", async ({ page }) => {
    await openMixed(page);
    await button(page, "Rotate page 1").click();
    // Hold back the rotate code and worker, so saving stays running until it is cancelled.
    await page.route("**/_next/static/**", () => {});
    await button(page, "Save PDF").click();
    await expect(page.getByRole("progressbar")).toBeVisible();
    await button(page, "Cancel").click();
    await captions(page).toEqual(["1 · 90°", "2", "3", "4"]);
  });

  test("a damaged PDF and a file that is not a PDF show clear errors", async ({ page }) => {
    await page.goto("/rotate-pdf/");
    const input = page.locator('input[type="file"]');
    await input.setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hello") });
    await expect(page.getByText("notes.txt is not a PDF. Choose a file that ends in .pdf.")).toBeVisible();
    await input.setInputFiles(corruptPdfFile("broken.pdf"));
    await expect(page.getByText("This file can't be read. It may be damaged. Choose a different file.")).toBeVisible();
    await button(page, "Choose a different file").click();
    await input.setInputFiles(pdfFile("ok.pdf", 1));
    await expect(page.getByText("1 page will turn")).toBeVisible();
  });
});
