import { open, readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { PDFDocument, decodePDFRawStream, type PDFArray, type PDFRawStream } from "pdf-lib";
import { corruptPdfFile, joinFiles, scanFile, stubClipboard, textPdfFile, watchConsole } from "./fixtures";
import { guardNetwork } from "./network-guard";

const RULES = ["Garden rules for visitors", "Please close the wooden gate", "Dogs must stay on a lead"];
const HOURS = ["Opening hours", "Every day from morning to evening"];

const recognise = (page: Page) => page.getByRole("button", { name: "Recognise text" });
const output = (page: Page) => page.getByLabel("Recognised text");
const ready = (page: Page) => expect(page.getByText("Your searchable PDF is ready")).toBeVisible({ timeout: 60_000 });
const openText = (page: Page) => page.getByRole("tab", { name: "Text" }).click();
/** Line breaks and blank lines depend on how the engine groups lines, so only the words are compared. */
const words = (text: string) => text.split(/\s+/).filter(Boolean).join(" ");
const outputWords = async (page: Page) => words(await output(page).inputValue());

type PickedFile = { name: string; mimeType: string; buffer: Buffer };
const pick = (page: Page, file: PickedFile) => page.locator('input[type="file"]').setInputFiles(file);

async function download(page: Page) {
  const promise = page.waitForEvent("download");
  await page.getByRole("link", { name: /^Download .*-searchable\.pdf$/ }).click();
  const file = await promise;
  return { name: file.suggestedFilename(), buffer: await readFile((await file.path())!) };
}

/** Matrix, with the position, of the first piece of invisible text on the first page. */
async function firstTextMatrix(buffer: Buffer): Promise<number[]> {
  const doc = await PDFDocument.load(buffer);
  const contents = doc.getPage(0).node.Contents() as PDFArray;
  const text = contents
    .asArray()
    .map((ref) => Buffer.from(decodePDFRawStream(doc.context.lookup(ref) as PDFRawStream).decode()).toString("latin1"))
    .join("\n");
  return /3 Tr[^]*?([-\d. ]+) Tm/.exec(text)![1].trim().split(/\s+/).map(Number);
}

test.describe("OCR", () => {
  // These tests read real pages with the real engine.
  test.slow();

  test("makes a scan searchable, with no leaks, stored data or console errors", async ({ page, baseURL }) => {
    const guard = guardNetwork(page, new URL(baseURL!).origin);
    const consoleErrors = await watchConsole(page);
    const copied = await stubClipboard(page);
    await page.goto("/ocr-pdf/");
    // The engine is only downloaded when it is needed.
    expect(guard.requests.filter(({ url }) => url.includes("tesseract"))).toEqual([]);
    await pick(page, await scanFile(page, "visitors.pdf", [RULES, HOURS]));
    await expect(page.getByLabel("English")).toBeChecked();
    await recognise(page).click();
    await ready(page);
    const result = await download(page);
    expect(result.name).toBe("visitors-searchable.pdf");
    expect((await PDFDocument.load(result.buffer)).getPageCount()).toBe(2);

    await openText(page);
    expect(await outputWords(page)).toBe(words([...RULES, ...HOURS].join(" ")));
    await page.getByLabel("Add page markers").check();
    expect(await output(page).inputValue()).toContain("--- Page 2 ---\nOpening hours");
    await page.getByRole("button", { name: "Copy all" }).click();
    await expect(page.getByRole("button", { name: "Copied" })).toBeVisible();
    expect(await copied()).toContain("--- Page 1 ---");
    const textPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download .txt" }).click();
    expect((await textPromise).suggestedFilename()).toBe("visitors.txt");

    await page.waitForLoadState("networkidle");
    expect(guard.leaks(["Garden", "wooden", "Opening", "visitors"])).toEqual([]);
    const models = guard.requests.filter(({ url }) => url.includes("traineddata")).map(({ url }) => new URL(url).pathname);
    expect(models).toEqual(["/vendor/tesseract-7.0.0/lang/eng.traineddata.gz"]);
    expect(await page.evaluate(async () => [localStorage.length, (await indexedDB.databases()).length])).toEqual([0, 0]);
    // The engine writes its notices to the error log. Anything else is a real problem.
    expect(consoleErrors.filter((text) => !/Estimating resolution|Parameter not found/.test(text))).toEqual([]);

    // Proof from outside this tool: the new file's text can be read like any other PDF's.
    await page.goto("/extract-text/");
    await pick(page, { name: "again.pdf", mimeType: "application/pdf", buffer: result.buffer });
    await page.getByRole("button", { name: "Extract text" }).click();
    await expect(page.getByLabel("Extracted text")).toHaveValue(/Garden rules for visitors\n+Please close the wooden gate/);
  });

  test("the text sits on the printed words, also on a crooked scan", async ({ page }) => {
    await page.goto("/ocr-pdf/");
    const lean = 0.03;
    await pick(page, await scanFile(page, "crooked.pdf", [RULES], { lean }));
    await recognise(page).click();
    await ready(page);
    const { buffer } = await download(page);
    await openText(page);
    expect(await outputWords(page)).toBe(words(RULES.join(" ")));

    const [, , , , x, y] = await firstTextMatrix(buffer);
    // Where scanFile drew the first word: 130, 200 on a 1240 x 1754 picture, turned around its centre.
    const [fromX, fromY] = [130 - 620, 200 - 877];
    const drawn = [620 + fromX * Math.cos(lean) - fromY * Math.sin(lean), 877 + fromX * Math.sin(lean) + fromY * Math.cos(lean)];
    expect(Math.abs(x - (drawn[0] * 595) / 1240)).toBeLessThan(6);
    expect(Math.abs(y - (842 - (drawn[1] * 842) / 1754))).toBeLessThan(8);

    // Other tools still see whole lines, not loose words.
    await page.goto("/extract-text/");
    await pick(page, { name: "again.pdf", mimeType: "application/pdf", buffer });
    await page.getByRole("button", { name: "Extract text" }).click();
    await expect(page.getByLabel("Extracted text")).toHaveValue(/Garden rules for visitors\n+Please close the wooden gate/);
  });

  test("skips pages with text, unless asked to read them", async ({ page }) => {
    await page.goto("/ocr-pdf/");
    const file = await joinFiles("mixed.pdf", [
      textPdfFile("a.pdf", [["Typed words"]]),
      await scanFile(page, "b.pdf", [HOURS]),
      await scanFile(page, "c.pdf", [RULES]),
    ]);
    await pick(page, file);
    await page.getByLabel("Pages", { exact: true }).fill("2, 1");
    await recognise(page).click();
    await ready(page);
    await expect(page.getByText("Page 1 already had text, so it was left as it was.")).toBeVisible();
    await openText(page);
    expect(await outputWords(page)).toBe(words([...HOURS, "Typed words"].join(" ")));
    // Only the Start over link is on the first tab.
    await page.getByRole("tab", { name: "Searchable PDF" }).click();
    await page.getByRole("button", { name: "Start over" }).click();

    await pick(page, file);
    await page.getByRole("button", { name: "Page 1", exact: true }).click();
    await page.getByLabel(/^Read pages that already have text too/).check();
    await expect(page.getByText("Words on those pages may show up twice when you search.", { exact: true })).toBeVisible();
    await recognise(page).click();
    await ready(page);
    await expect(page.getByText("already had text")).toHaveCount(0);
  });

  test("a PDF that already has text needs no engine and stays as it is", async ({ page }) => {
    const models: string[] = [];
    page.on("request", (request) => {
      if (request.url().includes("tesseract")) models.push(request.url());
    });
    await page.goto("/ocr-pdf/");
    await pick(page, textPdfFile("typed.pdf", [["Typed words"], ["More words"]]));
    await recognise(page).click();
    await expect(page.getByText("All of these pages already have text")).toBeVisible();
    await expect(output(page)).toHaveValue("Typed words\n\nMore words");
    await expect(page.getByRole("tab")).toHaveCount(0);
    expect(models).toEqual([]);
    await page.getByRole("button", { name: "Change pages" }).click();
    await expect(recognise(page)).toBeVisible();
  });

  test("an empty scan explains what to try", async ({ page }) => {
    await page.goto("/ocr-pdf/");
    await pick(page, await scanFile(page, "blank.pdf", [[]]));
    await recognise(page).click();
    await expect(page.getByText("No text was found on these pages.")).toBeVisible({ timeout: 60_000 });
    await expect(page.getByRole("link", { name: /^Rotate PDF tool/ })).toHaveAttribute("href", "/rotate-pdf/");
    await expect(recognise(page)).toBeEnabled();
  });

  test("a language that cannot be downloaded is explained, and works on the next try", async ({ page }) => {
    await page.goto("/ocr-pdf/");
    await pick(page, await scanFile(page, "visitors.pdf", [HOURS]));
    await page.route("**/deu.traineddata.gz", (route) => route.abort());
    await page.getByLabel("German").check();
    await recognise(page).click();
    await expect(page.getByText("a language could not be downloaded")).toBeVisible({ timeout: 60_000 });
    await expect(page.getByLabel("German")).toBeChecked();
    await page.getByLabel("German").uncheck();
    await recognise(page).click();
    await ready(page);
  });

  test("runs offline once the engine and language are there", async ({ playwright, browserName, baseURL }, testInfo) => {
    test.skip(browserName !== "chromium", "Playwright's offline mode ignores the browser cache in Firefox and WebKit");
    // A real profile keeps its cache on disk, like a visitor's browser. Playwright's usual one is in memory and can drop files.
    const context = await playwright.chromium.launchPersistentContext(testInfo.outputPath("profile"), { baseURL });
    try {
      const page = await context.newPage();
      await page.goto("/ocr-pdf/");
      const file = await scanFile(page, "visitors.pdf", [HOURS]);
      for (const offline of [false, true]) {
        await context.setOffline(offline);
        await pick(page, file);
        await recognise(page).click();
        await ready(page);
        await page.getByRole("button", { name: "Start over" }).click();
      }
    } finally {
      await context.close();
    }
  });

  test("keeps reading in a background tab, where unfinished previews are given up", async ({ page }) => {
    await page.clock.install();
    await page.goto("/ocr-pdf/");
    const file = await scanFile(page, "visitors.pdf", [HOURS, RULES]);
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route("**/*.traineddata.gz", async (route) => {
      await held;
      await route.continue();
    });
    // What browsers do to hidden tabs: animation frames, which previews wait for, never come.
    await page.evaluate(() => {
      window.requestAnimationFrame = () => 0;
    });
    await pick(page, file);
    // Playwright's own click waits for animation frames.
    await recognise(page).focus();
    const model = page.waitForRequest("**/*.traineddata.gz");
    await page.keyboard.press("Enter");
    await model;
    await page.clock.fastForward(21_000);
    release();
    await ready(page);
  });

  test("shows progress, stays usable and can be cancelled", async ({ page }) => {
    await page.goto("/ocr-pdf/");
    await pick(page, await scanFile(page, "visitors.pdf", [RULES, HOURS]));
    // Hold back the model, so the run stays active until it is cancelled.
    await page.route("**/*.traineddata.gz", () => {});
    await page.getByLabel("Pages", { exact: true }).fill("2");
    await recognise(page).click();
    await expect(page.getByRole("progressbar", { name: "Getting the text reader ready" })).toBeVisible();
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByLabel("Pages", { exact: true })).toHaveValue("2");
    await page.unroute("**/*.traineddata.gz");
    await recognise(page).click();
    await expect(page.getByRole("progressbar", { name: "Reading page 1 of 1" })).toBeVisible();
    await ready(page);
  });

  test("works from the keyboard, and needs a language", async ({ page }) => {
    await page.goto("/ocr-pdf/");
    await pick(page, await scanFile(page, "visitors.pdf", [HOURS]));
    await page.getByLabel("English").focus();
    await page.keyboard.press("Space");
    await expect(page.getByText("Choose at least one language.")).toBeVisible();
    await expect(recognise(page)).toBeDisabled();
    await page.keyboard.press("Space");
    await recognise(page).focus();
    await page.keyboard.press("Enter");
    await ready(page);
    await page.getByRole("tab", { name: "Searchable PDF" }).focus();
    await page.keyboard.press("ArrowRight");
    await expect(output(page)).toBeVisible();
  });

  test("protected, damaged, wrong-type and oversized files show a clear error", async ({ page }, testInfo) => {
    await page.goto("/ocr-pdf/");
    await pick(page, textPdfFile("locked.pdf", [["Do not copy"]], { forbidCopy: true }));
    await expect(page.getByText("This PDF has restrictions that stop it from being changed or copied.")).toBeVisible();
    await expect(recognise(page)).toHaveCount(0);
    await page.getByRole("button", { name: "Choose a different file" }).click();
    await pick(page, corruptPdfFile("broken.pdf"));
    await expect(page.getByText("This file can't be read. It may be damaged.")).toBeVisible();
    await page.getByRole("button", { name: "Choose a different file" }).click();
    await pick(page, { name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hello") });
    await expect(page.getByText("notes.txt is not a PDF.")).toBeVisible();

    // An empty file stretched to just over the limit; it is refused by size, before it is read.
    const big = testInfo.outputPath("big.pdf");
    const handle = await open(big, "w");
    await handle.truncate(300 * 1024 * 1024 + 1);
    await handle.close();
    await page.locator('input[type="file"]').setInputFiles(big);
    await expect(page.getByText("big.pdf is over 300 MB")).toBeVisible();
  });
});
