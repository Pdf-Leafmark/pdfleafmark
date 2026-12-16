import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { pageLabels, pdfFile, watchConsole } from "./fixtures";
import { guardNetwork } from "./network-guard";

test.describe("merge: producing the PDF", () => {
  test("merges files in the chosen order and downloads the result, without leaks", async ({ page, baseURL }) => {
    const guard = guardNetwork(page, new URL(baseURL!).origin);
    const consoleErrors = await watchConsole(page);

    await page.goto("/merge-pdf/");
    await page.locator('input[type="file"]').setInputFiles([pdfFile("a.pdf", 2), pdfFile("b.pdf"), pdfFile("c.pdf")]);
    // Put c.pdf first.
    await page.getByRole("button", { name: "Move c.pdf up" }).click();
    await page.getByRole("button", { name: "Move c.pdf up" }).click();

    await page.getByRole("button", { name: "Merge PDFs" }).click();
    await expect(page.getByText("Your merged PDF is ready")).toBeVisible();
    await expect(page.getByText(/3 files combined into one PDF: 4 pages/)).toBeVisible();

    const link = page.getByRole("link", { name: "Download merged.pdf" });
    await expect(link).toHaveAttribute("href", /^blob:/);
    const downloadPromise = page.waitForEvent("download");
    await link.click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe("merged.pdf");
    const bytes = await readFile((await download.path())!);

    expect(await pageLabels(bytes)).toEqual(["C", "A p1", "A p2", "B"]);

    await page.waitForLoadState("networkidle");
    expect(guard.leaks()).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test("Start over revokes the download URL and returns to an empty tool", async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as unknown as { __revoked: string[] };
      w.__revoked = [];
      const original = URL.revokeObjectURL.bind(URL);
      URL.revokeObjectURL = (url: string) => {
        w.__revoked.push(url);
        original(url);
      };
    });
    await page.goto("/merge-pdf/");
    await page.locator('input[type="file"]').setInputFiles([pdfFile("a.pdf"), pdfFile("b.pdf")]);
    await page.getByRole("button", { name: "Merge PDFs" }).click();

    const link = page.getByRole("link", { name: "Download merged.pdf" });
    const href = (await link.getAttribute("href"))!;
    await page.getByRole("button", { name: "Start over" }).click();

    await expect(page.getByRole("button", { name: "Select PDF files" })).toBeVisible();
    await expect(page.getByRole("list", { name: "Selected files, in merge order" })).toHaveCount(0);
    const revoked = await page.evaluate(() => (window as unknown as { __revoked: string[] }).__revoked);
    expect(revoked).toContain(href);
  });

  test("announces the result to screen readers", async ({ page }) => {
    await page.goto("/merge-pdf/");
    await page.locator('input[type="file"]').setInputFiles([pdfFile("a.pdf", 3), pdfFile("b.pdf")]);
    await page.getByRole("button", { name: "Merge PDFs" }).click();
    await expect(page.locator('[aria-live="polite"]').filter({ hasText: "Merge finished" })).toHaveText(
      "Merge finished. Your 4-page PDF is ready to download.",
    );
  });
});
