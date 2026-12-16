import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { pdfFile } from "./fixtures";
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
