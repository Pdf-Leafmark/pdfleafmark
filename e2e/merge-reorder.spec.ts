import { expect, test, type Page } from "@playwright/test";
import { pdfFile as pdf } from "./fixtures";

async function addFiles(page: Page) {
  await page.goto("/merge-pdf/");
  await page.locator('input[type="file"]').setInputFiles([pdf("a.pdf"), pdf("b.pdf"), pdf("c.pdf")]);
  await order(page).toEqual(["a.pdf", "b.pdf", "c.pdf"]);
}

/** Current file order, read from each row's title attribute (the visible name has a hidden "1. " prefix). */
const order = (page: Page) => ({
  toEqual: (names: string[]) =>
    expect
      .poll(() =>
        page
          .getByRole("list", { name: "Selected files, in merge order" })
          .locator("p[title]")
          .evaluateAll((els) => els.map((el) => el.getAttribute("title"))),
      )
      .toEqual(names),
});

/** dnd-kit's screen-reader live region. Waiting on it keeps drag steps in sync with the sensor (WebKit needs a frame to measure). */
const dragStatus = (page: Page) => page.locator('[id^="DndLiveRegion"]');

test.describe("merge: reordering files", () => {
  test("Move up / Move down buttons", async ({ page }) => {
    await addFiles(page);
    await page.getByRole("button", { name: "Move a.pdf down" }).click();
    await order(page).toEqual(["b.pdf", "a.pdf", "c.pdf"]);
    await page.getByRole("button", { name: "Move c.pdf up" }).click();
    await order(page).toEqual(["b.pdf", "c.pdf", "a.pdf"]);
    await expect(page.getByRole("button", { name: "Move b.pdf up" })).toBeDisabled();
  });

  test("keyboard drag with the handle", async ({ page }) => {
    await addFiles(page);
    const handle = page.getByRole("button", { name: "Drag to reorder a.pdf" });
    await handle.focus();
    await page.keyboard.press("Space");
    await expect(handle).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("ArrowDown");
    await expect(dragStatus(page)).toHaveText("a.pdf is over position 2 of 3.");
    await page.keyboard.press("ArrowDown");
    await expect(dragStatus(page)).toHaveText("a.pdf is over position 3 of 3.");
    await page.keyboard.press("Space");
    await order(page).toEqual(["b.pdf", "c.pdf", "a.pdf"]);
  });

  test("mouse drag with the handle", async ({ page, isMobile }) => {
    test.skip(isMobile, "mouse drag is desktop-only; touch uses the same pointer sensor");
    await addFiles(page);
    const handle = page.getByRole("button", { name: "Drag to reorder c.pdf" });
    const target = page.getByRole("button", { name: "Drag to reorder a.pdf" });
    const from = (await handle.boundingBox())!;
    const to = (await target.boundingBox())!;
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    // Move past the activation distance first, then wait for the drag to start.
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2 - 10, { steps: 3 });
    await expect(handle).toHaveAttribute("aria-pressed", "true");
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2 - 10, { steps: 12 });
    await expect(dragStatus(page)).toHaveText("c.pdf is over position 1 of 3.");
    await page.mouse.up();
    await order(page).toEqual(["c.pdf", "a.pdf", "b.pdf"]);
  });
});
