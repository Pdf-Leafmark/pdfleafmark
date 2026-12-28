import { expect, test } from "@playwright/test";
import { holdPreviews, pdfFile } from "./fixtures";

// Browsers drop a click when the element that was pressed is replaced before the release. The
// preview replaces its placeholder at any moment, so it must never be what is pressed.
for (const path of ["/split-pdf/", "/extract-text/", "/organize-pdf/"]) {
  test(`${path} keeps a press on a page while its preview appears`, async ({ page }) => {
    const releasePreviews = await holdPreviews(page);
    await page.goto(path);
    await page.locator('input[type="file"]').setInputFiles(pdfFile("a.pdf"));
    if (path === "/organize-pdf/") await page.getByRole("button", { name: "Select pages" }).click();

    const tile = page.getByRole("button", { name: /^Page 1\b/ });
    await expect(tile.locator("img")).toHaveCount(0);
    await tile.hover(); // also scrolls the tile out from under a sticky bar
    await page.mouse.down();
    await releasePreviews();
    await expect(tile.locator("img")).toBeVisible();
    await page.mouse.up();
    await expect(tile).toHaveAttribute("aria-pressed", "true");
  });
}
