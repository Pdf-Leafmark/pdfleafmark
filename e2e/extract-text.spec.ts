import { open, readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { corruptPdfFile, stubClipboard, textPdfFile, watchConsole } from "./fixtures";
import { guardNetwork } from "./network-guard";

const PAGES = [
  ["Garden handbook", "", "", "Welcome to the garden.", "Please close the gate."],
  ["Opening hours", "Every day from 8 to 17"],
  [], // no text, like a scan
  ["Contacts"],
];
const PAGE_1 = "Garden handbook\n\nWelcome to the garden.\nPlease close the gate.";
const PAGE_2 = "Opening hours\nEvery day from 8 to 17";

const output = (page: Page) => page.getByLabel("Extracted text");
const extract = (page: Page) => page.getByRole("button", { name: "Extract text" }).click();
const pagesInput = (page: Page) => page.getByLabel("Pages", { exact: true });

async function openDoc(page: Page, file = textPdfFile("handbook.pdf", PAGES)) {
  await page.goto("/extract-text/");
  await page.locator('input[type="file"]').setInputFiles(file);
}

test.describe("extract text", () => {
  test("extracts, copies and downloads every page, with no leaks or console errors", async ({ page, baseURL }) => {
    const guard = guardNetwork(page, new URL(baseURL!).origin);
    const consoleErrors = await watchConsole(page);
    const copied = await stubClipboard(page);
    await openDoc(page);
    await extract(page);

    const all = `${PAGE_1}\n\n${PAGE_2}\n\nContacts`;
    await expect(output(page)).toHaveValue(all);
    await expect(page.getByText("Page 3 has no selectable text.")).toBeVisible();

    await page.getByRole("button", { name: "Copy all" }).click();
    await expect(page.getByRole("button", { name: "Copied" })).toBeVisible();
    expect(await copied()).toBe(all);

    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download .txt" }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe("handbook.txt");
    expect(await readFile((await download.path())!, "utf8")).toBe(all);

    await page.waitForLoadState("networkidle");
    expect(guard.leaks(["Garden handbook", "Welcome to the garden", "handbook.pdf"])).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test("chosen pages, page markers and Change pages", async ({ page }) => {
    await openDoc(page);
    await page.getByRole("button", { name: "Page 4", exact: true }).click();
    await page.getByRole("button", { name: "Page 2", exact: true }).click();
    await expect(pagesInput(page)).toHaveValue("2, 4");
    await extract(page);
    await expect(output(page)).toHaveValue(`${PAGE_2}\n\nContacts`);
    await page.getByLabel("Add page markers").check();
    await expect(output(page)).toHaveValue(`--- Page 2 ---\n${PAGE_2}\n\n--- Page 4 ---\nContacts`);

    await page.getByRole("button", { name: "Change pages" }).click();
    await expect(pagesInput(page)).toHaveValue("2, 4");
    // Typed order is kept.
    await pagesInput(page).fill("4, 1");
    await extract(page);
    await expect(output(page)).toHaveValue(`--- Page 4 ---\nContacts\n\n--- Page 1 ---\n${PAGE_1}`);

    await page.getByRole("button", { name: "Choose a different file" }).click();
    await expect(page.getByRole("button", { name: "Select a PDF file" })).toBeVisible();
  });

  test("a wrong page range explains itself and blocks extraction", async ({ page }) => {
    await openDoc(page);
    await pagesInput(page).fill("9");
    await expect(page.getByText("Page 9 doesn't exist. This PDF has 4 pages.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Extract text" })).toBeDisabled();
  });

  test("works from the keyboard", async ({ page }) => {
    await openDoc(page);
    await page.getByRole("button", { name: "Page 4", exact: true }).focus();
    await page.keyboard.press("Space");
    await page.getByRole("button", { name: "Extract text" }).focus();
    await page.keyboard.press("Enter");
    await expect(output(page)).toHaveValue("Contacts");
    await page.getByLabel("Add page markers").focus();
    await page.keyboard.press("Space");
    await expect(output(page)).toHaveValue("--- Page 4 ---\nContacts");
  });

  test("pages without text explain why, and other pages can still be chosen", async ({ page }) => {
    await openDoc(page);
    await pagesInput(page).fill("3");
    await extract(page);
    await expect(page.getByText("These pages have no selectable text.")).toBeVisible();
    await pagesInput(page).fill("4");
    await extract(page);
    await expect(output(page)).toHaveValue("Contacts");
    await expect(page.getByText("These pages have no selectable text.")).toHaveCount(0);
  });

  test("shows progress and can be cancelled, keeping the page choice", async ({ page }) => {
    await openDoc(page);
    await expect(page.getByRole("button", { name: "Extract text" })).toBeEnabled();
    // Hold back the extraction code, so the run stays active until it is cancelled.
    await page.route("**/_next/static/**", () => {});
    await pagesInput(page).fill("4");
    await extract(page);
    await expect(page.getByRole("progressbar", { name: "Reading the text" })).toBeVisible();
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(pagesInput(page)).toHaveValue("4");
  });

  test("a refused copy tells the user what to do", async ({ page }) => {
    await stubClipboard(page, { refuse: true });
    await openDoc(page);
    await extract(page);
    await page.getByRole("button", { name: "Copy all" }).click();
    await expect(page.getByText("Your browser didn't allow copying.")).toBeVisible();
    await expect(output(page)).toBeVisible();
  });

  test("copies to the real clipboard", async ({ page, context, browserName }) => {
    test.skip(browserName !== "chromium", "only Chromium lets tests read the clipboard");
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await openDoc(page, textPdfFile("a.pdf", [["Clipboard check"]]));
    await extract(page);
    await page.getByRole("button", { name: "Copy all" }).click();
    await expect(page.getByRole("button", { name: "Copied" })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("Clipboard check");
  });

  test("a PDF that forbids copying is refused", async ({ page }) => {
    await openDoc(page, textPdfFile("locked.pdf", [["Do not copy"]], { forbidCopy: true }));
    await expect(page.getByText("This PDF has restrictions that stop it from being changed or copied.")).toBeVisible();
    await expect(page.getByText("1 page", { exact: false }).first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Extract text" })).toHaveCount(0);
  });

  test("damaged, wrong-type and oversized files show a clear error", async ({ page }, testInfo) => {
    await openDoc(page, corruptPdfFile("broken.pdf"));
    await expect(page.getByText("This file can't be read. It may be damaged.")).toBeVisible();
    await page.getByRole("button", { name: "Choose a different file" }).click();

    const input = page.locator('input[type="file"]');
    await input.setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hello") });
    await expect(page.getByText("notes.txt is not a PDF. Choose a file that ends in .pdf.")).toBeVisible();

    // An empty file stretched to just over the limit; it is refused by size, before it is read.
    const big = testInfo.outputPath("big.pdf");
    const handle = await open(big, "w");
    await handle.truncate(300 * 1024 * 1024 + 1);
    await handle.close();
    await input.setInputFiles(big);
    await expect(page.getByText("big.pdf is over 300 MB", { exact: false })).toBeVisible();
  });
});
