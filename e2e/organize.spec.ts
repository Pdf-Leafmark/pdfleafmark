import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { PDFDocument, type PDFRawStream } from "pdf-lib";
import { corruptPdfFile, pdfFile, watchConsole } from "./fixtures";
import { guardNetwork } from "./network-guard";

/** Opens the organize tool with a PDF of `pages` pages labelled "DOC p1", "DOC p2", ... */
async function openDoc(page: Page, pages: number) {
  await page.goto("/organize-pdf/");
  await page.locator('input[type="file"]').setInputFiles(pdfFile("doc.pdf", pages));
  await expect(page.getByText(`${pages} pages`, { exact: false })).toBeVisible();
  await expect(tiles(page)).toHaveCount(pages);
}

const pageList = (page: Page) => page.getByRole("list", { name: "Pages, in their new order" });
const tiles = (page: Page) => pageList(page).getByRole("listitem");

/** The tiles' captions in order, e.g. ["Page 2", "Page 1 · copy", "Blank page · 90°"]. */
const captions = (page: Page) => ({
  toEqual: (expected: string[]) =>
    expect.poll(() => pageList(page).locator(":scope > li > p").allTextContents()).toEqual(expected),
});

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

/** Opens a tile's More actions menu and picks an item. */
async function menu(page: Page, tile: string, item: string) {
  await button(page, `More actions for ${tile}`).click();
  await page.getByRole("menuitem", { name: item }).click();
}

/** Saves, downloads and describes each page: its label ("DOC p2", or "blank"), size and rotation. */
async function saveAndRead(page: Page) {
  await button(page, "Save PDF").click();
  await expect(page.getByText("Your PDF is ready")).toBeVisible();
  const link = page.getByRole("link", { name: "Download doc-organized.pdf" });
  await expect(link).toHaveAttribute("href", /^blob:/);
  const downloadPromise = page.waitForEvent("download");
  await link.click();
  const file = await downloadPromise;
  expect(file.suggestedFilename()).toBe("doc-organized.pdf");
  const doc = await PDFDocument.load(new Uint8Array(await readFile((await file.path())!)));
  return doc.getPages().map((p) => {
    const stream = p.node.Contents() as PDFRawStream | undefined;
    const text = stream ? Buffer.from(stream.getContents()).toString("latin1") : "";
    return {
      label: stream ? (/\((.*?)\) Tj/.exec(text)?.[1] ?? "?") : "blank",
      rotation: p.getRotation().angle,
      size: `${Math.round(p.getWidth())}x${Math.round(p.getHeight())}`,
    };
  });
}

/** dnd-kit's screen-reader live region. Waiting on it keeps drag steps in sync with the sensor. */
const dragStatus = (page: Page) => page.locator('[id^="DndLiveRegion"]');

test.describe("organize: editing pages", () => {
  test("shows a preview of every page from same-origin pdf.js, with no leaks or console errors", async ({
    page,
    baseURL,
  }) => {
    const guard = guardNetwork(page, new URL(baseURL!).origin);
    const consoleErrors = await watchConsole(page);
    await openDoc(page, 4);

    for (const n of [1, 2, 3, 4]) {
      const img = tiles(page).nth(n - 1).getByRole("img", { name: `Page ${n}` });
      await img.scrollIntoViewIfNeeded();
      await expect(img).toHaveAttribute("src", /^blob:/);
    }
    await captions(page).toEqual(["Page 1", "Page 2", "Page 3", "Page 4"]);
    await expect(button(page, "Undo")).toBeDisabled();
    await expect(button(page, "Reset")).toBeDisabled();

    await page.waitForLoadState("networkidle");
    expect(guard.requests.some((r) => r.url.includes("/vendor/pdfjs-"))).toBe(true);
    expect(guard.leaks()).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test("rotate, duplicate, delete, move and insert blank pages, then save", async ({ page, baseURL }) => {
    const guard = guardNetwork(page, new URL(baseURL!).origin);
    const consoleErrors = await watchConsole(page);
    await openDoc(page, 4);

    await button(page, "Rotate page 2, position 2").click();
    await captions(page).toEqual(["Page 1", "Page 2 · 90°", "Page 3", "Page 4"]);
    await button(page, "Duplicate page 1, position 1").click();
    await captions(page).toEqual(["Page 1", "Page 1 · copy", "Page 2 · 90°", "Page 3", "Page 4"]);
    await button(page, "Delete page 3, position 4").click();
    await captions(page).toEqual(["Page 1", "Page 1 · copy", "Page 2 · 90°", "Page 4"]);
    await menu(page, "page 4, position 4", "Move to start");
    await captions(page).toEqual(["Page 4", "Page 1", "Page 1 · copy", "Page 2 · 90°"]);
    await menu(page, "page 2, position 4", "Insert blank page after");
    await captions(page).toEqual(["Page 4", "Page 1", "Page 1 · copy", "Page 2 · 90°", "Blank page · 90°"]);
    await expect(page.getByText("4 pages → 5 pages")).toBeVisible();

    expect(await saveAndRead(page)).toEqual([
      { label: "DOC p4", rotation: 0, size: "595x842" },
      { label: "DOC p1", rotation: 0, size: "595x842" },
      { label: "DOC p1", rotation: 0, size: "595x842" },
      { label: "DOC p2", rotation: 90, size: "595x842" },
      { label: "blank", rotation: 90, size: "595x842" },
    ]);

    // Keep editing returns with the changes intact.
    await button(page, "Keep editing").click();
    await captions(page).toEqual(["Page 4", "Page 1", "Page 1 · copy", "Page 2 · 90°", "Blank page · 90°"]);

    await page.waitForLoadState("networkidle");
    expect(guard.leaks()).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test("icon-only buttons show a tooltip on hover and on keyboard focus", async ({ page, isMobile }) => {
    test.skip(isMobile, "tooltips are hover and focus help; touch relies on the buttons' labels");
    await openDoc(page, 2);
    const rotate = button(page, "Rotate page 1, position 1");

    await rotate.hover();
    await expect(page.getByRole("tooltip")).toHaveText("Rotate 90° clockwise");
    // The tooltip is extra help: the button's accessible name stays its own label.
    await expect(rotate).toHaveAccessibleName("Rotate page 1, position 1");

    // Radix waits for a pointer move outside its grace area before closing, so move in steps like a real mouse.
    await page.mouse.move(0, 0, { steps: 5 });
    await expect(page.getByRole("tooltip")).toHaveCount(0);
    await button(page, "Duplicate page 1, position 1").focus();
    await expect(page.getByRole("tooltip")).toHaveText("Duplicate page");
  });

  test("Undo steps back and Reset restores the original pages", async ({ page }) => {
    await openDoc(page, 3);
    await button(page, "Delete page 1, position 1").click();
    await button(page, "Rotate page 3, position 2").click();
    await captions(page).toEqual(["Page 2", "Page 3 · 90°"]);
    await button(page, "Undo").click();
    await captions(page).toEqual(["Page 2", "Page 3"]);
    await button(page, "Reset").click();
    await captions(page).toEqual(["Page 1", "Page 2", "Page 3"]);
    await expect(button(page, "Reset")).toBeDisabled();
    // Reset itself can be undone.
    await button(page, "Undo").click();
    await captions(page).toEqual(["Page 2", "Page 3"]);
  });

  test("the last page cannot be deleted", async ({ page }) => {
    await openDoc(page, 2);
    await button(page, "Delete page 1, position 1").click();
    await expect(button(page, "Delete page 2, position 1")).toBeDisabled();
  });

  test("select mode: bulk rotate, duplicate and delete", async ({ page }) => {
    await openDoc(page, 4);
    await button(page, "Select pages").click();
    await expect(button(page, "Rotate page 1, position 1")).toHaveCount(0);
    const bar = page.getByRole("group", { name: "Actions for selected pages" });
    await expect(bar.getByText("None selected")).toBeVisible();

    await button(page, "Page 1, position 1").click();
    await button(page, "Page 3, position 3").click();
    await expect(button(page, "Page 3, position 3")).toHaveAttribute("aria-pressed", "true");
    await expect(bar.getByText("2 selected")).toBeVisible();

    await bar.getByRole("button", { name: "Rotate", exact: true }).click();
    await captions(page).toEqual(["Page 1 · 90°", "Page 2", "Page 3 · 90°", "Page 4"]);
    await bar.getByRole("button", { name: "Duplicate", exact: true }).click();
    await captions(page).toEqual([
      "Page 1 · 90°",
      "Page 1 · copy · 90°",
      "Page 2",
      "Page 3 · 90°",
      "Page 3 · copy · 90°",
      "Page 4",
    ]);
    await bar.getByRole("button", { name: "Delete", exact: true }).click();
    await captions(page).toEqual(["Page 1 · copy · 90°", "Page 2", "Page 3 · copy · 90°", "Page 4"]);
    await expect(bar.getByText("None selected")).toBeVisible();

    // Deleting everything is not allowed.
    await bar.getByRole("button", { name: "Select all" }).click();
    await expect(bar.getByText("4 selected")).toBeVisible();
    await expect(bar.getByRole("button", { name: "Delete", exact: true })).toBeDisabled();

    await button(page, "Done selecting").click();
    await expect(bar).toHaveCount(0);
    await expect(button(page, "Rotate page 2, position 2")).toBeVisible();

    expect((await saveAndRead(page)).map((p) => `${p.label}@${p.rotation}`)).toEqual([
      "DOC p1@90",
      "DOC p2@0",
      "DOC p3@90",
      "DOC p4@0",
    ]);
  });

  test("keyboard drag with the handle", async ({ page }) => {
    await openDoc(page, 3);
    const handle = button(page, "Drag to reorder page 1, position 1");
    await handle.focus();
    await page.keyboard.press("Space");
    await expect(handle).toHaveAttribute("aria-pressed", "true");
    // Arrow keys move in two dimensions; one step right works whether the grid has 2 or 5 columns.
    await page.keyboard.press("ArrowRight");
    await expect(dragStatus(page)).toHaveText("Page 1 is over position 2 of 3.");
    await page.keyboard.press("Space");
    await captions(page).toEqual(["Page 2", "Page 1", "Page 3"]);
  });

  test("mouse drag with the handle", async ({ page, isMobile }) => {
    test.skip(isMobile, "mouse drag is desktop-only; touch uses the same pointer sensor");
    await openDoc(page, 3);
    const handle = button(page, "Drag to reorder page 3, position 3");
    const target = button(page, "Drag to reorder page 1, position 1");
    const from = (await handle.boundingBox())!;
    const to = (await target.boundingBox())!;
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    // Move past the activation distance first, then wait for the drag to start.
    await page.mouse.move(from.x + from.width / 2 - 10, from.y + from.height / 2, { steps: 3 });
    // The "Picked up" message is replaced at once by "is over", so wait for the latter.
    await expect(dragStatus(page)).toHaveText("Page 3 is over position 3 of 3.");
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 10 });
    await expect(dragStatus(page)).toHaveText("Page 3 is over position 1 of 3.");
    await page.mouse.up();
    await captions(page).toEqual(["Page 3", "Page 1", "Page 2"]);
  });

  test("a damaged PDF shows a clear error", async ({ page }) => {
    await page.goto("/organize-pdf/");
    await page.locator('input[type="file"]').setInputFiles(corruptPdfFile("broken.pdf"));
    await expect(page.getByText("This file can't be read. It may be damaged. Choose a different file.")).toBeVisible();
    await button(page, "Choose a different file").click();
    await expect(page.getByRole("button", { name: "Select a PDF file" })).toBeVisible();
  });

  test("a file that is not a PDF is refused", async ({ page }) => {
    await page.goto("/organize-pdf/");
    await page
      .locator('input[type="file"]')
      .setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hello") });
    await expect(page.getByText("notes.txt is not a PDF. Choose a file that ends in .pdf.")).toBeVisible();
  });
});
