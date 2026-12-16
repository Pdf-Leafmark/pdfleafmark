import { expect, test, type Page } from "@playwright/test";
import { corruptPdfFile, pdfFile } from "./fixtures";
import { guardNetwork } from "./network-guard";

const pagesInput = (page: Page) => page.getByLabel("Pages", { exact: true });
const tile = (page: Page, n: number) => page.getByRole("button", { name: `Page ${n}`, exact: true });

async function openDoc(page: Page, pages: number) {
  await page.goto("/split-pdf/");
  await page.locator('input[type="file"]').setInputFiles(pdfFile("doc.pdf", pages));
  await expect(page.getByText(`${pages} pages`)).toBeVisible();
}

test.describe("split: choosing pages", () => {
  test("renders a preview of every page from same-origin pdf.js, with no leaks", async ({ page, baseURL }) => {
    const guard = guardNetwork(page, new URL(baseURL!).origin);
    await openDoc(page, 4);

    const tiles = page.getByRole("list", { name: "Page previews" }).getByRole("listitem");
    await expect(tiles).toHaveCount(4);
    for (const n of [1, 2, 3, 4]) {
      // Pages render lazily as they come into view (on phones the grid starts below the fold).
      await tile(page, n).scrollIntoViewIfNeeded();
      const img = tile(page, n).locator("img");
      await expect(img).toHaveAttribute("src", /^blob:/);
      await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth)).toBeGreaterThan(0);
    }

    await page.waitForLoadState("networkidle");
    expect(guard.requests.some((r) => r.url.includes("/vendor/pdfjs-"))).toBe(true);
    expect(guard.leaks()).toEqual([]);
  });

  test("tapping pages fills in the ranges, and typing ranges selects pages", async ({ page }) => {
    await openDoc(page, 5);
    await expect(page.getByRole("button", { name: "Split PDF" })).toBeDisabled();

    await tile(page, 2).click();
    await tile(page, 3).click();
    await tile(page, 5).click();
    await expect(pagesInput(page)).toHaveValue("2-3, 5");
    await expect(tile(page, 2)).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("button", { name: "Split PDF" })).toBeEnabled();

    await tile(page, 3).click();
    await expect(pagesInput(page)).toHaveValue("2, 5");

    await pagesInput(page).fill("1, 4-");
    for (const [n, pressed] of [[1, true], [2, false], [3, false], [4, true], [5, true]] as const) {
      await expect(tile(page, n)).toHaveAttribute("aria-pressed", String(pressed));
    }

    await page.getByRole("button", { name: "Clear", exact: true }).click();
    await expect(pagesInput(page)).toHaveValue("");
    await page.getByRole("button", { name: "Select all" }).click();
    await expect(pagesInput(page)).toHaveValue("1-5");
  });

  test("pages can be toggled with the keyboard", async ({ page }) => {
    await openDoc(page, 3);
    await tile(page, 2).focus();
    await page.keyboard.press("Space");
    await expect(tile(page, 2)).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("Enter");
    await expect(tile(page, 2)).toHaveAttribute("aria-pressed", "false");
    await page.keyboard.press("Enter");
    await expect(pagesInput(page)).toHaveValue("2");
    await expect(page.locator('[aria-live="polite"]').filter({ hasText: "Page 2" })).toHaveText(
      "Page 2 selected. 1 page selected.",
    );
  });

  test("an invalid range explains the problem and blocks splitting", async ({ page }) => {
    await openDoc(page, 5);
    await pagesInput(page).fill("2, 9");
    await expect(page.getByText("Page 9 doesn't exist. This PDF has 5 pages.")).toBeVisible();
    await expect(pagesInput(page)).toHaveAttribute("aria-invalid", "true");
    await expect(page.getByRole("button", { name: "Split PDF" })).toBeDisabled();

    await pagesInput(page).fill("4-2");
    await expect(page.getByText('"4-2" goes backwards. Put the lower page number first.')).toBeVisible();

    await pagesInput(page).fill("2-4");
    await expect(pagesInput(page)).not.toHaveAttribute("aria-invalid");
    await expect(page.getByRole("button", { name: "Split PDF" })).toBeEnabled();
  });

  test("a damaged file shows an error and cannot be split", async ({ page }) => {
    await page.goto("/split-pdf/");
    await page.locator('input[type="file"]').setInputFiles(corruptPdfFile("broken.pdf"));
    await expect(page.getByText("This file can't be read. It may be damaged. Choose a different file.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Split PDF" })).toHaveCount(0);

    await page.getByRole("button", { name: "Choose a different file" }).click();
    await expect(page.getByRole("button", { name: "Select a PDF file" })).toBeVisible();
  });

  test("a file that is not a PDF is refused with a clear message", async ({ page }) => {
    await page.goto("/split-pdf/");
    await page
      .locator('input[type="file"]')
      .setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hello") });
    await expect(page.getByRole("alert").filter({ hasText: "notes.txt" })).toContainText(
      "notes.txt is not a PDF. Choose a file that ends in .pdf.",
    );
    await expect(page.getByRole("button", { name: "Select a PDF file" })).toBeVisible();
  });

  test("Choose a different file clears the previews and the selection", async ({ page }) => {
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
    await tile(page, 1).scrollIntoViewIfNeeded();
    const img = tile(page, 1).locator("img");
    await expect(img).toHaveAttribute("src", /^blob:/);
    const src = (await img.getAttribute("src"))!;
    await tile(page, 1).click();

    await page.getByRole("button", { name: "Choose a different file" }).click();
    await page.locator('input[type="file"]').setInputFiles(pdfFile("other.pdf", 3));
    await expect(page.getByText("3 pages")).toBeVisible();
    await expect(pagesInput(page)).toHaveValue("");
    const revoked = await page.evaluate(() => (window as unknown as { __revoked: string[] }).__revoked);
    expect(revoked).toContain(src);
  });
});
