import { readFile } from "node:fs/promises";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { unzipSync } from "fflate";
import { pageLabels, pdfFile, watchConsole } from "./fixtures";
import { guardNetwork } from "./network-guard";

/** Opens the split tool with a PDF of `pages` pages labelled "DOC p1", "DOC p2", ... */
async function openDoc(page: Page, pages: number) {
  await page.goto("/split-pdf/");
  await page.locator('input[type="file"]').setInputFiles(pdfFile("doc.pdf", pages));
  await expect(page.getByText(`${pages} pages`)).toBeVisible();
}

/** Clicks a download link and returns the file's name and bytes. */
async function download(page: Page, link: Locator) {
  await expect(link).toHaveAttribute("href", /^blob:/);
  const downloadPromise = page.waitForEvent("download");
  await link.click();
  const file = await downloadPromise;
  return { name: file.suggestedFilename(), bytes: new Uint8Array(await readFile((await file.path())!)) };
}

const pagesInput = (page: Page) => page.getByLabel("Pages", { exact: true });

test.describe("split: producing the PDFs", () => {
  test("extracts chosen pages into one PDF, in typed order, without leaks", async ({ page, baseURL }) => {
    const guard = guardNetwork(page, new URL(baseURL!).origin);
    const consoleErrors = await watchConsole(page);

    await openDoc(page, 5);
    await pagesInput(page).fill("4, 1-2");
    await expect(page.getByText("Creates 1 PDF.")).toBeVisible();
    await page.getByRole("button", { name: "Split PDF" }).click();

    await expect(page.getByText("Your PDF is ready")).toBeVisible();
    await expect(page.getByText(/^3 pages, /)).toBeVisible();
    const { name, bytes } = await download(page, page.getByRole("link", { name: "Download doc-pages-1-2_4.pdf" }));
    expect(name).toBe("doc-pages-1-2_4.pdf");
    expect(await pageLabels(bytes)).toEqual(["DOC p4", "DOC p1", "DOC p2"]);

    await page.waitForLoadState("networkidle");
    expect(guard.leaks()).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test("makes one PDF per range, downloadable as a ZIP or one by one", async ({ page, baseURL }) => {
    const guard = guardNetwork(page, new URL(baseURL!).origin);

    await openDoc(page, 5);
    await pagesInput(page).fill("1-2, 5");
    await page.getByRole("radio", { name: /^One PDF per range/ }).check();
    await expect(page.getByText("Creates 2 PDFs, also as one ZIP.")).toBeVisible();
    await page.getByRole("button", { name: "Split PDF" }).click();

    await expect(page.getByText("Your 2 PDFs are ready")).toBeVisible();
    const zip = await download(page, page.getByRole("link", { name: /^Download all as ZIP/ }));
    expect(zip.name).toBe("doc-split.zip");
    const files = unzipSync(zip.bytes);
    expect(Object.keys(files).sort()).toEqual(["doc-page-5.pdf", "doc-pages-1-2.pdf"]);
    expect(await pageLabels(files["doc-pages-1-2.pdf"])).toEqual(["DOC p1", "DOC p2"]);
    expect(await pageLabels(files["doc-page-5.pdf"])).toEqual(["DOC p5"]);

    const single = await download(page, page.getByRole("link", { name: "Download doc-page-5.pdf" }));
    expect(single.name).toBe("doc-page-5.pdf");
    expect(await pageLabels(single.bytes)).toEqual(["DOC p5"]);

    await page.waitForLoadState("networkidle");
    expect(guard.leaks()).toEqual([]);
  });

  test("saves every page as its own PDF", async ({ page, baseURL }) => {
    const guard = guardNetwork(page, new URL(baseURL!).origin);

    await openDoc(page, 3);
    await page.getByRole("radio", { name: /^Every page/ }).check();
    // No page needs to be chosen in this mode.
    await expect(page.getByText("Creates 3 PDFs, also as one ZIP.")).toBeVisible();
    await page.getByRole("button", { name: "Split PDF" }).click();

    await expect(page.getByText("Your 3 PDFs are ready")).toBeVisible();
    await expect(page.getByRole("list", { name: "Split files" }).getByRole("listitem")).toHaveCount(3);
    const zip = await download(page, page.getByRole("link", { name: /^Download all as ZIP/ }));
    const files = unzipSync(zip.bytes);
    expect(Object.keys(files).sort()).toEqual(["doc-page-1.pdf", "doc-page-2.pdf", "doc-page-3.pdf"]);
    for (const n of [1, 2, 3]) {
      expect(await pageLabels(files[`doc-page-${n}.pdf`])).toEqual([`DOC p${n}`]);
    }

    await page.waitForLoadState("networkidle");
    expect(guard.leaks()).toEqual([]);
  });

  test("Start over revokes every download URL and returns to an empty tool", async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as unknown as { __revoked: string[] };
      w.__revoked = [];
      const original = URL.revokeObjectURL.bind(URL);
      URL.revokeObjectURL = (url: string) => {
        w.__revoked.push(url);
        original(url);
      };
    });
    await openDoc(page, 2);
    await page.getByRole("radio", { name: /^Every page/ }).check();
    await page.getByRole("button", { name: "Split PDF" }).click();

    const links = page.getByRole("link", { name: /^Download/ });
    await expect(links).toHaveCount(3); // the ZIP and two PDFs
    const hrefs = await links.evaluateAll((els) => els.map((el) => el.getAttribute("href")!));
    await page.getByRole("button", { name: "Start over" }).click();

    await expect(page.getByRole("button", { name: "Select a PDF file" })).toBeVisible();
    const revoked = await page.evaluate(() => (window as unknown as { __revoked: string[] }).__revoked);
    expect(revoked).toEqual(expect.arrayContaining(hrefs));
  });

  test("announces the result to screen readers", async ({ page }) => {
    await openDoc(page, 4);
    await pagesInput(page).fill("2-4");
    await page.getByRole("button", { name: "Split PDF" }).click();
    await expect(page.locator('[aria-live="polite"]').filter({ hasText: "Split finished" })).toHaveText(
      "Split finished. Your 3-page PDF is ready to download.",
    );
  });
});
