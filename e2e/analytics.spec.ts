import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { makeForm, makePng, photoPdf, protectPdf } from "../lib/pdf/test-fixtures";
import { makePdf, pdfFile, scanFile, stubClipboard, textPdfFile } from "./fixtures";
import { ANALYTICS_ORIGIN, guardNetwork } from "./network-guard";
import { ROUTES } from "./routes";

/**
 * Analytics (AGENTS.md > Hard rules 4). The tracker is replaced with a recorder, so these tests
 * check exactly what the tools hand to analytics, without sending anything.
 */

type Recorded = [name: string, data?: Record<string, unknown>];

/** Replaces window.umami with a recorder and blocks the real endpoint, in case the build has a website ID. */
async function recordAnalytics(page: Page) {
  await page.route(`${ANALYTICS_ORIGIN}/**`, (route) => route.abort());
  await page.addInitScript(() => {
    const calls: unknown[] = [];
    const w = window as unknown as { __analytics: unknown[]; umami: unknown };
    w.__analytics = calls;
    // A setter-less property, so a tracker loaded later cannot replace the recorder.
    Object.defineProperty(window, "umami", {
      value: { track: (name: string, data?: unknown) => calls.push(data === undefined ? [name] : [name, data]) },
      writable: false,
    });
  });
  return () => page.evaluate(() => (window as unknown as { __analytics: Recorded[] }).__analytics);
}

test.describe("analytics", () => {
  // E2E tests must run against a build without NEXT_PUBLIC_UMAMI_WEBSITE_ID (as in CI), so the
  // other tests never send real events. If this fails locally, move .env.local aside and rebuild.
  test("a build without a website ID ships no tracker", () => {
    for (const route of ROUTES) {
      const file = route.path === "/" ? "out/index.html" : `out${route.path}index.html`;
      expect(readFileSync(file, "utf8"), `${file} has the tracker: rebuild without the website ID`).not.toContain(
        "/analytics/umami.js",
      );
    }
  });

  test("merge reports started, completed and downloaded with bucketed counts only", async ({ page, baseURL }) => {
    const guard = guardNetwork(page, new URL(baseURL!).origin);
    const events = await recordAnalytics(page);

    await page.goto("/merge-pdf/");
    await page.locator('input[type="file"]').setInputFiles([pdfFile("a.pdf", 2), pdfFile("b.pdf"), pdfFile("c.pdf")]);
    await page.getByRole("button", { name: "Merge PDFs" }).click();
    await expect(page.getByText("Your merged PDF is ready")).toBeVisible();

    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("link", { name: "Download merged.pdf" }).click();
    await downloadPromise;

    expect(await events()).toEqual([
      ["merge-pdf-started", { tool: "merge-pdf", files: "3-5" }],
      ["merge-pdf-completed", { tool: "merge-pdf", files: "3-5", pages: "1-10" }],
      ["merge-pdf-downloaded", { tool: "merge-pdf", files: "3-5", pages: "1-10" }],
    ]);
    expect(JSON.stringify(await events())).not.toMatch(/\.pdf/);
    expect(guard.leaks()).toEqual([]);
  });

  test("split reports started, completed and downloaded with bucketed counts only", async ({ page, baseURL }) => {
    const guard = guardNetwork(page, new URL(baseURL!).origin);
    const events = await recordAnalytics(page);

    await page.goto("/split-pdf/");
    await page.locator('input[type="file"]').setInputFiles(pdfFile("secret-report.pdf", 5));
    await page.getByRole("radio", { name: /^Every page/ }).check();
    await page.getByRole("button", { name: "Split PDF" }).click();
    await expect(page.getByText("Your 5 PDFs are ready")).toBeVisible();

    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("link", { name: /^Download all as ZIP/ }).click();
    await downloadPromise;

    expect(await events()).toEqual([
      ["split-pdf-started", { tool: "split-pdf", files: "3-5", pages: "1-10" }],
      ["split-pdf-completed", { tool: "split-pdf", files: "3-5", pages: "1-10" }],
      ["split-pdf-downloaded", { tool: "split-pdf", files: "3-5", pages: "1-10" }],
    ]);
    expect(JSON.stringify(await events())).not.toMatch(/secret|\.pdf/);
    expect(guard.leaks()).toEqual([]);
  });

  test("split reports a cancel", async ({ page }) => {
    const events = await recordAnalytics(page);

    await page.goto("/split-pdf/");
    await page.locator('input[type="file"]').setInputFiles(pdfFile("a.pdf", 2));
    await page.getByRole("radio", { name: /^Every page/ }).check();
    await expect(page.getByRole("button", { name: "Split PDF" })).toBeEnabled();
    // Hold back the split code and worker, so the split stays running until it is cancelled.
    await page.route("**/_next/static/**", () => {});
    await page.getByRole("button", { name: "Split PDF" }).click();
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByRole("button", { name: "Split PDF" })).toBeVisible();

    expect(await events()).toEqual([
      ["split-pdf-started", { tool: "split-pdf", files: "2", pages: "1-10" }],
      ["split-pdf-cancelled", { tool: "split-pdf", files: "2", pages: "1-10" }],
    ]);
  });

  test("organize reports started, completed and downloaded with the result's page bucket only", async ({
    page,
    baseURL,
  }) => {
    const guard = guardNetwork(page, new URL(baseURL!).origin);
    const events = await recordAnalytics(page);

    await page.goto("/organize-pdf/");
    await page.locator('input[type="file"]').setInputFiles(pdfFile("secret-report.pdf", 10));
    await page.getByRole("button", { name: "Duplicate page 1, position 1" }).click();
    await page.getByRole("button", { name: "Save PDF" }).click();
    await expect(page.getByText("Your PDF is ready")).toBeVisible();

    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("link", { name: "Download secret-report-organized.pdf" }).click();
    await downloadPromise;

    expect(await events()).toEqual([
      ["organize-pdf-started", { tool: "organize-pdf", pages: "11-50" }],
      ["organize-pdf-completed", { tool: "organize-pdf", pages: "11-50" }],
      ["organize-pdf-downloaded", { tool: "organize-pdf", pages: "11-50" }],
    ]);
    expect(JSON.stringify(await events())).not.toMatch(/secret|\.pdf/);
    expect(guard.leaks()).toEqual([]);
  });

  test("organize reports a cancel", async ({ page }) => {
    const events = await recordAnalytics(page);

    await page.goto("/organize-pdf/");
    await page.locator('input[type="file"]').setInputFiles(pdfFile("a.pdf", 2));
    await expect(page.getByRole("button", { name: "Save PDF" })).toBeVisible();
    // Hold back the organize code and worker, so saving stays running until it is cancelled.
    await page.route("**/_next/static/**", () => {});
    await page.getByRole("button", { name: "Save PDF" }).click();
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByRole("button", { name: "Save PDF" })).toBeVisible();

    expect(await events()).toEqual([
      ["organize-pdf-started", { tool: "organize-pdf", pages: "1-10" }],
      ["organize-pdf-cancelled", { tool: "organize-pdf", pages: "1-10" }],
    ]);
  });

  test("rotate reports the page bucket only, never angles or chosen pages", async ({ page, baseURL }) => {
    const guard = guardNetwork(page, new URL(baseURL!).origin);
    const events = await recordAnalytics(page);
    const save = page.getByRole("button", { name: "Save PDF" });

    await page.goto("/rotate-pdf/");
    await page.locator('input[type="file"]').setInputFiles(pdfFile("secret-report.pdf", 12));
    await page.getByRole("radio", { name: "Odd" }).check();
    await page.getByRole("button", { name: "Rotate left" }).click();
    await save.click();
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("link", { name: "Download secret-report-rotated.pdf" }).click();
    await downloadPromise;

    const data = { tool: "rotate-pdf", pages: "11-50" };
    expect(await events()).toEqual([
      ["rotate-pdf-started", data],
      ["rotate-pdf-completed", data],
      ["rotate-pdf-downloaded", data],
    ]);
    expect(guard.leaks(["secret-report"])).toEqual([]);
  });

  test("rotate reports a cancel", async ({ page }) => {
    const events = await recordAnalytics(page);

    await page.goto("/rotate-pdf/");
    await page.locator('input[type="file"]').setInputFiles(pdfFile("a.pdf", 2));
    await page.getByRole("button", { name: "Rotate right" }).click();
    // Hold back the rotate code and worker, so saving stays running until it is cancelled.
    await page.route("**/_next/static/**", () => {});
    await page.getByRole("button", { name: "Save PDF" }).click();
    await page.getByRole("button", { name: "Cancel" }).click();

    const data = { tool: "rotate-pdf", pages: "1-10" };
    expect(await events()).toEqual([
      ["rotate-pdf-started", data],
      ["rotate-pdf-cancelled", data],
    ]);
  });

  test("watermark reports the page bucket and text or image, never the watermark or its settings", async ({ page, baseURL }) => {
    const guard = guardNetwork(page, new URL(baseURL!).origin);
    const events = await recordAnalytics(page);

    await page.goto("/watermark-pdf/");
    await page.locator('input[type="file"]').setInputFiles(pdfFile("secret-report.pdf", 12));
    await page.getByRole("textbox", { name: "Text" }).fill("secret-words");
    await page.getByRole("combobox", { name: "Font" }).selectOption("Lora");
    await page.getByRole("button", { name: "Save PDF" }).click();
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("link", { name: "Download secret-report-watermarked.pdf" }).click();
    await downloadPromise;

    const data = { tool: "watermark-pdf", pages: "11-50", mark: "text" };
    expect(await events()).toEqual([
      ["watermark-pdf-started", data],
      ["watermark-pdf-completed", data],
      ["watermark-pdf-downloaded", data],
    ]);
    expect(guard.leaks(["secret-report", "secret-words"])).toEqual([]);
  });

  test("page numbers report the page bucket only, never the text or the settings", async ({ page, baseURL }) => {
    const guard = guardNetwork(page, new URL(baseURL!).origin);
    const events = await recordAnalytics(page);

    await page.goto("/add-page-numbers/");
    await page.locator('input[type="file"]').setInputFiles(pdfFile("secret-report.pdf", 12));
    await page.getByRole("radio", { name: "Custom", exact: true }).check();
    await page.getByRole("textbox", { name: "Custom text" }).fill("secret-words {n}");
    await page.getByRole("button", { name: "Save PDF" }).click();
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("link", { name: "Download secret-report-numbered.pdf" }).click();
    await downloadPromise;

    const data = { tool: "add-page-numbers", pages: "11-50" };
    expect(await events()).toEqual([
      ["add-page-numbers-started", data],
      ["add-page-numbers-completed", data],
      ["add-page-numbers-downloaded", data],
    ]);
    expect(guard.leaks(["secret-report", "secret-words"])).toEqual([]);
  });

  test("PDF to images reports the page bucket only, never the format or the settings", async ({ page, baseURL }) => {
    const guard = guardNetwork(page, new URL(baseURL!).origin);
    const events = await recordAnalytics(page);

    await page.goto("/pdf-to-images/");
    await page.locator('input[type="file"]').setInputFiles(pdfFile("secret-report.pdf", 12));
    await page.getByRole("textbox", { name: "Pages" }).fill("2");
    await page.getByRole("radio", { name: "Screen" }).check();
    await page.getByRole("button", { name: "Convert to PNG" }).click();
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("link", { name: "Download secret-report-page-02.png" }).click();
    await downloadPromise;

    const data = { tool: "pdf-to-images", pages: "11-50" };
    expect(await events()).toEqual([
      ["pdf-to-images-started", data],
      ["pdf-to-images-completed", data],
      ["pdf-to-images-downloaded", data],
    ]);
    expect(guard.leaks(["secret-report"])).toEqual([]);
  });

  test("images to PDF reports the image bucket, and HEIC photos that can't be opened", async ({ page, baseURL }) => {
    const guard = guardNetwork(page, new URL(baseURL!).origin);
    const events = await recordAnalytics(page);
    const image = (name: string) => ({ name, mimeType: "image/png", buffer: Buffer.from(makePng({ width: 40, height: 30 })) });
    const heic = { name: "secret.heic", mimeType: "image/heic", buffer: Buffer.from("\0\0\0\x18ftypheic\0\0\0\0mif1heic", "latin1") };

    await page.goto("/images-to-pdf/");
    await page.locator('input[type="file"]').setInputFiles([image("secret-1.png"), image("secret-2.png"), image("secret-3.png"), heic]);
    await expect(page.getByRole("button", { name: "Create PDF" })).toBeEnabled();
    await page.getByRole("combobox", { name: "Page size" }).selectOption("legal");
    await page.getByRole("button", { name: "Create PDF" }).click();
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("link", { name: "Download images.pdf" }).click();
    await downloadPromise;

    const data = { tool: "images-to-pdf", files: "3-5" };
    expect(await events()).toEqual([
      ["images-to-pdf-failed", { tool: "images-to-pdf", files: "1", reason: "heic-unsupported" }],
      ["images-to-pdf-started", data],
      ["images-to-pdf-completed", data],
      ["images-to-pdf-downloaded", data],
    ]);
    expect(guard.leaks(["secret"])).toEqual([]);
  });

  test("annotate reports the page bucket and the types used, never what was added", async ({ page, baseURL }) => {
    const guard = guardNetwork(page, new URL(baseURL!).origin);
    const events = await recordAnalytics(page);

    await page.goto("/annotate-pdf/");
    await page.locator('input[type="file"]').setInputFiles(pdfFile("secret-report.pdf", 12));
    for (const name of ["Note", "Rectangle", "Arrow"]) {
      await page.getByRole("button", { name, exact: true }).click();
      await page.getByRole("button", { name: "Add to page" }).click();
      if (name === "Note") await page.getByRole("textbox", { name: "Note text" }).fill("secret-words");
    }
    await page.getByRole("button", { name: "Save PDF" }).click();
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("link", { name: "Download secret-report-annotated.pdf" }).click();
    await downloadPromise;

    const data = { tool: "annotate-pdf", pages: "11-50", kinds: "shape,note" };
    expect(await events()).toEqual([
      ["annotate-pdf-started", data],
      ["annotate-pdf-completed", data],
      ["annotate-pdf-downloaded", data],
    ]);
    expect(guard.leaks(["secret-report", "secret-words"])).toEqual([]);
  });

  test("fill form reports the page bucket, never fields, answers or the lock", async ({ page, baseURL }) => {
    const guard = guardNetwork(page, new URL(baseURL!).origin);
    const events = await recordAnalytics(page);
    const buffer = Buffer.from(await makeForm());

    await page.goto("/fill-pdf-form/");
    await page.locator('input[type="file"]').first().setInputFiles({ name: "secret-form.pdf", mimeType: "application/pdf", buffer });
    await page.getByLabel("Full name", { exact: true }).fill("secret-words");
    await page.getByLabel(/^Lock the answers/).check();
    await page.getByText("Answers file", { exact: true }).click();
    const exported = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export" }).click();
    await exported;
    await page.getByRole("button", { name: "Save PDF" }).click();
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("link", { name: "Download secret-form-filled.pdf" }).click();
    await downloadPromise;

    const data = { tool: "fill-pdf-form", pages: "1-10" };
    expect(await events()).toEqual([
      ["fill-pdf-form-started", data],
      ["fill-pdf-form-completed", data],
      ["fill-pdf-form-downloaded", data],
    ]);
    expect(guard.leaks(["secret-form", "secret-words", "person.name"])).toEqual([]);
  });

  test("fill form reports a PDF without fields as a no-fields failure", async ({ page }) => {
    const events = await recordAnalytics(page);
    await page.goto("/fill-pdf-form/");
    await page.locator('input[type="file"]').first().setInputFiles(pdfFile("secret-report.pdf", 12));
    await expect(page.getByText("This PDF has no fillable fields")).toBeVisible();
    await expect.poll(events).toEqual([
      ["fill-pdf-form-failed", { tool: "fill-pdf-form", pages: "11-50", reason: "no-fields" }],
    ]);
  });

  test("extract-text reports started, completed, copied and downloaded, never the text", async ({ page, baseURL }) => {
    const guard = guardNetwork(page, new URL(baseURL!).origin);
    const events = await recordAnalytics(page);
    await stubClipboard(page);

    await page.goto("/extract-text/");
    await page.locator('input[type="file"]').setInputFiles(textPdfFile("secret-report.pdf", [["Secret line"], ["More"]]));
    await page.getByRole("button", { name: "Extract text" }).click();
    await expect(page.getByLabel("Extracted text")).toHaveValue("Secret line\n\nMore");
    await page.getByRole("button", { name: "Copy all" }).click();
    await expect(page.getByRole("button", { name: "Copied" })).toBeVisible();
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download .txt" }).click();
    await downloadPromise;

    const data = { tool: "extract-text", pages: "1-10" };
    expect(await events()).toEqual([
      ["extract-text-started", data],
      ["extract-text-completed", data],
      ["extract-text-copied", data],
      ["extract-text-downloaded", data],
    ]);
    expect(guard.leaks(["Secret line", "secret-report"])).toEqual([]);
  });

  test("extract-text reports pages without text as a no-text failure", async ({ page }) => {
    const events = await recordAnalytics(page);

    await page.goto("/extract-text/");
    await page.locator('input[type="file"]').setInputFiles(textPdfFile("scan.pdf", [[], []]));
    await page.getByRole("button", { name: "Extract text" }).click();
    await expect(page.getByText("These pages have no selectable text.")).toBeVisible();

    expect(await events()).toEqual([
      ["extract-text-started", { tool: "extract-text", pages: "1-10" }],
      ["extract-text-failed", { tool: "extract-text", pages: "1-10", reason: "no-text" }],
    ]);
  });

  test("extract-text reports a cancel", async ({ page }) => {
    const events = await recordAnalytics(page);

    await page.goto("/extract-text/");
    await page.locator('input[type="file"]').setInputFiles(textPdfFile("a.pdf", [["One"]]));
    await expect(page.getByRole("button", { name: "Extract text" })).toBeEnabled();
    // Hold back the extraction code, so the run stays active until it is cancelled.
    await page.route("**/_next/static/**", () => {});
    await page.getByRole("button", { name: "Extract text" }).click();
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByRole("button", { name: "Extract text" })).toBeVisible();

    expect(await events()).toEqual([
      ["extract-text-started", { tool: "extract-text", pages: "1-10" }],
      ["extract-text-cancelled", { tool: "extract-text", pages: "1-10" }],
    ]);
  });

  test("ocr reports started, completed, downloaded and copied, never the text or the languages", async ({ page, baseURL }) => {
    test.slow(); // reads a real page
    const guard = guardNetwork(page, new URL(baseURL!).origin);
    const events = await recordAnalytics(page);
    await stubClipboard(page);

    await page.goto("/ocr-pdf/");
    await page.locator('input[type="file"]').setInputFiles(await scanFile(page, "secret-report.pdf", [["Garden secrets"]]));
    await page.getByLabel("French").check();
    await page.getByRole("button", { name: "Recognise text" }).click();
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("link", { name: "Download secret-report-searchable.pdf" }).click();
    await downloadPromise;
    await page.getByRole("tab", { name: "Text" }).click();
    await page.getByRole("button", { name: "Copy all" }).click();
    await expect(page.getByRole("button", { name: "Copied" })).toBeVisible();

    const data = { tool: "ocr-pdf", pages: "1-10" };
    expect(await events()).toEqual([
      ["ocr-pdf-started", data],
      ["ocr-pdf-completed", data],
      ["ocr-pdf-downloaded", data],
      ["ocr-pdf-copied", data],
    ]);
    expect(guard.leaks(["Garden", "secret-report"])).toEqual([]);
  });

  test("remove-pdf-password reports a wrong password as a category, and pages only once unlocked", async ({
    page,
    baseURL,
  }) => {
    const guard = guardNetwork(page, new URL(baseURL!).origin);
    const events = await recordAnalytics(page);
    const buffer = Buffer.from(await protectPdf(makePdf("S", 12), { password: "tulip" }));

    await page.goto("/remove-pdf-password/");
    await page.locator('input[type="file"]').setInputFiles({ name: "secret-report.pdf", mimeType: "application/pdf", buffer });
    const box = page.getByLabel("Password", { exact: true });
    await box.fill("daisy");
    await box.press("Enter");
    await expect(page.getByText("That password didn't open the file.")).toBeVisible();
    await box.fill("tulip");
    await box.press("Enter");
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("link", { name: "Download secret-report-unlocked.pdf" }).click();
    await downloadPromise;

    const tool = "remove-pdf-password";
    expect(await events()).toEqual([
      [`${tool}-started`, { tool }],
      [`${tool}-failed`, { tool, reason: "wrong-password" }],
      [`${tool}-started`, { tool }],
      [`${tool}-completed`, { tool, pages: "11-50" }],
      [`${tool}-downloaded`, { tool, pages: "11-50" }],
    ]);
    expect(guard.leaks(["secret-report", "tulip", "daisy"])).toEqual([]);
  });

  test("compress reports counts and the level, never sizes or settings", async ({ page, baseURL }) => {
    const guard = guardNetwork(page, new URL(baseURL!).origin);
    const events = await recordAnalytics(page);
    const buffer = Buffer.from(await photoPdf());

    await page.goto("/compress-pdf/");
    test.skip(!(await page.evaluate(() => "OffscreenCanvas" in window)), "this browser build can't save images again");
    await page.locator('input[type="file"]').setInputFiles({ name: "secret-report.pdf", mimeType: "application/pdf", buffer });
    await page.getByRole("radio", { name: "Target size" }).check();
    await page.getByLabel("Largest size for each file, in MB").fill("0.1234");
    await page.getByRole("checkbox", { name: "Make images grey" }).check();
    await page.getByRole("button", { name: "Compress PDF" }).click();
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("link", { name: "Download secret-report-compressed.pdf" }).click();
    await downloadPromise;

    const data = { tool: "compress-pdf", files: "1", level: "target-size" };
    expect(await events()).toEqual([
      ["compress-pdf-started", data],
      ["compress-pdf-completed", { ...data, pages: "1-10" }],
      ["compress-pdf-downloaded", { ...data, pages: "1-10" }],
    ]);
    expect(guard.leaks(["secret-report", "0.1234"])).toEqual([]);
  });

  test("compress reports a file that can't get smaller, and a cancel", async ({ page }) => {
    const events = await recordAnalytics(page);
    await page.goto("/compress-pdf/");
    await page.locator('input[type="file"]').setInputFiles(pdfFile("a.pdf"));
    await page.getByRole("radio", { name: "Light" }).check();
    await page.getByRole("checkbox", { name: "Remove document details" }).check();
    const compress = page.getByRole("button", { name: "Compress PDF" });
    // Hold back qpdf, so the run stays active until it is cancelled.
    await page.route("**/qpdf.wasm", () => {});
    await compress.click();
    await page.getByRole("button", { name: "Cancel" }).click();
    await page.unroute("**/qpdf.wasm");

    // The compressed copy itself can't be compressed any further.
    await compress.click();
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("link", { name: "Download a-compressed.pdf" }).click();
    const compact = await (await downloadPromise).path();
    await page.getByRole("button", { name: "Start over" }).click();
    await page.locator('input[type="file"]').setInputFiles({
      name: "b.pdf", mimeType: "application/pdf", buffer: readFileSync(compact),
    });
    await page.getByRole("radio", { name: "Light" }).check();
    await compress.click();
    await expect(page.getByText("This PDF is already compact")).toBeVisible();

    const recorded = await events();
    const data = { tool: "compress-pdf", files: "1", level: "light" };
    expect(recorded[1]).toEqual(["compress-pdf-cancelled", data]);
    expect(recorded.at(-1)).toEqual([
      "compress-pdf-failed",
      { ...data, pages: "1-10", reason: "no-gain" },
    ]);
  });

  test("merge reports a cancel", async ({ page }) => {
    const events = await recordAnalytics(page);

    await page.goto("/merge-pdf/");
    await page.locator('input[type="file"]').setInputFiles([pdfFile("a.pdf"), pdfFile("b.pdf")]);
    await expect(page.getByRole("button", { name: "Merge PDFs" })).toBeEnabled();
    // Hold back the merge code and worker, so the merge stays running until it is cancelled.
    await page.route("**/_next/static/**", () => {});
    await page.getByRole("button", { name: "Merge PDFs" }).click();
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByRole("button", { name: "Merge PDFs" })).toBeVisible();

    expect(await events()).toEqual([
      ["merge-pdf-started", { tool: "merge-pdf", files: "2" }],
      ["merge-pdf-cancelled", { tool: "merge-pdf", files: "2" }],
    ]);
  });
});
