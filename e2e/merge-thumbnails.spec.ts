import { expect, test } from "@playwright/test";
import { corruptPdfFile, pdfFile } from "./fixtures";
import { guardNetwork } from "./network-guard";

test.describe("merge: first-page thumbnails", () => {
  test("renders a preview and page count for each file, with no CSP violations or leaks", async ({ page, baseURL }) => {
    const guard = guardNetwork(page, new URL(baseURL!).origin);
    const violations: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") violations.push(msg.text());
    });
    await page.addInitScript(() => {
      document.addEventListener("securitypolicyviolation", (e) => {
        console.error(`CSP violation: ${e.violatedDirective} ${e.blockedURI}`);
      });
    });

    await page.goto("/merge-pdf/");
    await page
      .locator('input[type="file"]')
      .setInputFiles([pdfFile("alpha.pdf", 3, [0.8, 0.1, 0.1]), pdfFile("beta.pdf", 1, [0.1, 0.2, 0.8])]);

    for (const name of ["alpha.pdf", "beta.pdf"]) {
      const img = page.getByRole("img", { name: `First page of ${name}` });
      await expect(img).toBeVisible();
      await expect(img).toHaveAttribute("src", /^blob:/);
      await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth)).toBeGreaterThan(0);
    }
    await expect(page.getByText("3 pages")).toBeVisible();
    await expect(page.getByText("1 page", { exact: false }).last()).toBeVisible();
    await expect(page.getByRole("button", { name: "Merge PDFs" })).toBeEnabled();

    // pdf.js and its fonts load from our own origin only, and nothing carries the PDF bytes.
    await page.waitForLoadState("networkidle");
    expect(guard.requests.some((r) => r.url.includes("/vendor/pdfjs-"))).toBe(true);
    expect(guard.leaks()).toEqual([]);
    expect(violations).toEqual([]);
  });

  test("a damaged file shows an error and blocks merging until it is removed", async ({ page }) => {
    await page.goto("/merge-pdf/");
    await page.locator('input[type="file"]').setInputFiles([pdfFile("good.pdf"), corruptPdfFile("broken.pdf")]);

    await expect(page.getByText("This file can't be read. It may be damaged.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Merge PDFs" })).toBeDisabled();
    await expect(page.getByText("Remove the file that can't be read to merge.")).toBeVisible();

    await page.getByRole("button", { name: "Remove broken.pdf" }).click();
    await page.locator('input[type="file"]').setInputFiles([pdfFile("other.pdf")]);
    await expect(page.getByRole("img", { name: "First page of other.pdf" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Merge PDFs" })).toBeEnabled();
  });

  test("Clear all revokes the preview blob URLs", async ({ page }) => {
    // Record revocations. (Loading the old URL is no proof: Firefox serves it from its image cache.)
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
    const srcs: string[] = [];
    for (const name of ["a.pdf", "b.pdf"]) {
      const img = page.getByRole("img", { name: `First page of ${name}` });
      await expect(img).toBeVisible();
      srcs.push((await img.getAttribute("src"))!);
    }

    await page.getByRole("button", { name: "Clear all" }).click();
    await expect(page.getByRole("img", { name: /First page of/ })).toHaveCount(0);
    const revoked = await page.evaluate(() => (window as unknown as { __revoked: string[] }).__revoked);
    expect(revoked).toEqual(expect.arrayContaining(srcs));
  });
});
