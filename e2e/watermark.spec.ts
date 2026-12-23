import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { PDFDocument, PDFRawStream, decodePDFRawStream, degrees } from "pdf-lib";
import { corruptPdfFile, makePdf, pdfFile, watchConsole } from "./fixtures";
import { guardNetwork } from "./network-guard";

/** A 2x1 pixel PNG. */
const LOGO = {
  name: "secret-logo.png",
  mimeType: "image/png",
  buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAEUlEQVR4nGOQ9bvxX9bvBgMAECwDhszkBKwAAAAASUVORK5CYII=", "base64"),
};

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const radio = (page: Page, name: string) => page.getByRole("radio", { name, exact: true });
const slider = (page: Page, name: string) => page.getByRole("slider", { name, exact: true });
const marks = (page: Page) => page.getByTestId("watermark").locator("image");
const preview = (page: Page) => page.getByRole("group", { name: "Watermark preview" });

async function open(page: Page, pages = 4) {
  await page.goto("/watermark-pdf/");
  await page.locator('input[type="file"]').setInputFiles(pdfFile("report.pdf", pages));
  await expect(marks(page)).toHaveCount(1);
}

/** Where the watermark's centre is on the A4 preview, as fractions of the page. */
async function centre(page: Page) {
  const transform = await page.getByTestId("watermark").locator("g").first().getAttribute("transform");
  const [x, y] = /translate\(([\d.]+) ([\d.]+)\)/.exec(transform!)!.slice(1).map(Number);
  return [x / 1000, y / (1000 * (842 / 595))];
}

/** Saves, downloads, and returns the new PDF. */
async function saveAndRead(page: Page) {
  await button(page, "Save PDF").click();
  await expect(page.getByText("Your PDF is ready")).toBeVisible();
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download report-watermarked.pdf" }).click();
  const file = await downloadPromise;
  expect(file.suggestedFilename()).toBe("report-watermarked.pdf");
  return PDFDocument.load(new Uint8Array(await readFile((await file.path())!)));
}

/** How many watermarks each page has. */
function markCounts(doc: PDFDocument): number[] {
  return doc.getPages().map((page) => {
    const contents = page.node.Contents();
    if (!contents || !("size" in contents)) return 0;
    const last = contents.lookup(contents.size() - 1, PDFRawStream);
    const text = Buffer.from(decodePDFRawStream(last).decode()).toString("latin1");
    return text.match(/\/Watermark\S* Do/g)?.length ?? 0;
  });
}

test.describe("watermark", () => {
  test("marks every page with text, privately and without console errors", async ({ page, baseURL }) => {
    const guard = guardNetwork(page, new URL(baseURL!).origin);
    const consoleErrors = await watchConsole(page);
    await open(page);
    await page.getByRole("textbox", { name: "Text" }).fill("Secret draft");
    await expect(page.getByText("4 pages will be marked")).toBeVisible();
    expect(markCounts(await saveAndRead(page))).toEqual([1, 1, 1, 1]);

    await page.waitForLoadState("networkidle");
    expect(guard.leaks(["Secret draft", "report"])).toEqual([]);
    expect(consoleErrors).toEqual([]);

    await button(page, "Keep editing").click();
    await expect(page.getByRole("textbox", { name: "Text" })).toHaveValue("Secret draft");
  });

  test("marks with an image, privately", async ({ page, baseURL }) => {
    const guard = guardNetwork(page, new URL(baseURL!).origin);
    const consoleErrors = await watchConsole(page);
    await open(page, 2);
    await radio(page, "Image").check();
    await expect(page.getByText("Choose an image first")).toBeVisible();
    await expect(button(page, "Save PDF")).toBeDisabled();
    await page.getByTestId("watermark-image").setInputFiles(LOGO);
    await expect(page.getByText("secret-logo.png", { exact: true })).toBeVisible();
    await expect(marks(page)).toHaveCount(1);
    expect(markCounts(await saveAndRead(page))).toEqual([1, 1]);
    expect(guard.leaks(["secret-logo"])).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test("text in other scripts can be saved", async ({ page }) => {
    await open(page, 1);
    await page.getByRole("textbox", { name: "Text" }).fill("গোপনীয় سري 机密");
    expect(markCounts(await saveAndRead(page))).toEqual([1]);
  });

  test("a font is downloaded from this site only once it is chosen", async ({ page, baseURL }) => {
    const fonts: string[] = [];
    page.on("request", (r) => {
      if (r.resourceType() === "font") fonts.push(r.url());
    });
    await open(page, 1);
    const before = fonts.length;
    const picture = await marks(page).getAttribute("href");
    await page.getByRole("combobox", { name: "Font" }).selectOption("Pacifico");
    await expect(marks(page)).not.toHaveAttribute("href", picture!);
    expect(fonts.length).toBeGreaterThan(before);
    expect(before).toBeLessThanOrEqual(2);
    expect(fonts.every((url) => url.startsWith(baseURL!))).toBe(true);
  });

  test("says so when a font can't be downloaded", async ({ page }) => {
    await open(page, 1);
    await page.route("**/*.woff2", (route) => route.abort());
    await page.getByRole("combobox", { name: "Font" }).selectOption("Pacifico");
    await expect(page.getByText("This font could not be loaded")).toBeVisible();
    await expect(button(page, "Save PDF")).toBeEnabled();
  });

  test("any colour, from the picker or as a code", async ({ page }) => {
    await open(page, 1);
    const code = page.getByRole("textbox", { name: "Colour code" });
    await page.getByLabel("Pick any colour").fill("#c026d3");
    await expect(code).toHaveValue("#c026d3");
    await code.fill("1D4ED8");
    await code.blur();
    await expect(code).toHaveValue("#1d4ed8");
    await expect(page.getByLabel("Pick any colour")).toHaveValue("#1d4ed8");
    await code.fill("blue");
    await expect(page.getByText("Use 6 numbers or letters from a to f")).toBeVisible();
    await code.blur();
    await expect(code).toHaveValue("#1d4ed8");
    await radio(page, "Red").check();
    await expect(code).toHaveValue("#dc2626");
  });

  test("presets, dragging and arrow keys move it", async ({ page }) => {
    await open(page, 1);
    await slider(page, "Size").fill("30");
    await slider(page, "Angle").fill("0");
    expect((await centre(page)).map((n) => n.toFixed(2))).toEqual(["0.50", "0.50"]);
    await button(page, "Top left").click();
    await expect(button(page, "Top left")).toHaveAttribute("aria-pressed", "true");
    expect((await centre(page))[0]).toBeCloseTo(0.2, 2);

    await preview(page).scrollIntoViewIfNeeded();
    const box = (await marks(page).boundingBox())!;
    const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + box.width, from.y + 50, { steps: 5 });
    await page.mouse.up();
    // It moved by its own width, which is 30% of the page.
    expect((await centre(page))[0]).toBeCloseTo(0.5, 1);
    await expect(button(page, "Top left")).toHaveAttribute("aria-pressed", "false");

    const [x, y] = await centre(page);
    // The drag left the focus here, so the arrow keys work right away.
    await expect(button(page, "Move watermark")).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Shift+ArrowDown");
    const moved = await centre(page);
    expect(moved[0] - x).toBeCloseTo(0.01, 3);
    expect(moved[1] - y).toBeCloseTo(0.05, 3);
    expect(markCounts(await saveAndRead(page))).toEqual([1]);
  });

  test("repeats over the page, the same number as in the preview", async ({ page }) => {
    await open(page, 1);
    await page.getByRole("checkbox", { name: "Repeat" }).check();
    await expect(button(page, "Centre")).toBeDisabled();
    await expect(button(page, "Move watermark")).toHaveCount(0);
    await expect(marks(page).nth(8)).toBeAttached();
    const shown = await marks(page).count();
    expect(markCounts(await saveAndRead(page))).toEqual([shown]);
  });

  test("odd, even and custom pages", async ({ page }) => {
    await open(page);
    await radio(page, "Even").check();
    await expect(page.getByText("2 pages will be marked")).toBeVisible();
    await expect(page.getByText("Not marked")).toBeVisible();
    await expect(marks(page)).toHaveCount(0);
    await button(page, "Next page").click();
    await expect(marks(page)).toHaveCount(1);

    await radio(page, "Custom range").check();
    await expect(button(page, "Save PDF")).toBeDisabled();
    const range = page.getByRole("textbox", { name: "Page range" });
    await range.fill("2-9");
    await expect(page.getByText("Page 9 doesn't exist. This PDF has 4 pages.")).toBeVisible();
    await range.fill("1, 3-");
    expect(markCounts(await saveAndRead(page))).toEqual([1, 0, 1, 1]);
  });

  test("the saved page looks like the preview, also when rotated and cropped", async ({ page }) => {
    const doc = await PDFDocument.create();
    const sheet = doc.addPage([500, 700]);
    sheet.setCropBox(50, 100, 400, 500);
    sheet.setRotation(degrees(90));
    const source = { name: "report.pdf", mimeType: "application/pdf", buffer: Buffer.from(await doc.save()) };
    await page.goto("/watermark-pdf/");
    await page.locator('input[type="file"]').setInputFiles(source);
    await radio(page, "Black").check();
    await slider(page, "Opacity").fill("100");
    await slider(page, "Size").fill("40");
    await slider(page, "Angle").fill("30");
    await button(page, "Top right").click();
    await expect(marks(page)).toHaveCount(1);
    const box = (await marks(page).locator("..").evaluate((g) => {
      const m = (g as SVGGElement).getBoundingClientRect();
      const sheetBox = g.closest("svg")!.querySelector("image")!.getBoundingClientRect();
      return [m.left, m.top, m.right, m.bottom].map((n, i) =>
        i % 2 ? (n - sheetBox.top) / sheetBox.height : (n - sheetBox.left) / sheetBox.width,
      );
    }))!;
    const saved = Buffer.from(await (await saveAndRead(page)).save());

    // Opens the result again: its page picture now contains the watermark. Finds the dark pixels.
    await button(page, "Start over").click();
    await page.locator('input[type="file"]').setInputFiles({ ...source, buffer: saved });
    const sheetImage = preview(page).locator("svg svg > image");
    await expect(sheetImage).toHaveAttribute("href", /^blob:/);
    const ink = await sheetImage.evaluate(async (el) => {
      const image = new Image();
      image.src = el.getAttribute("href")!;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const context = canvas.getContext("2d")!;
      context.drawImage(image, 0, 0);
      const { data, width, height } = context.getImageData(0, 0, canvas.width, canvas.height);
      const found = [1, 1, 0, 0];
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          if (data[(y * width + x) * 4] > 128) continue;
          found[0] = Math.min(found[0], x / width);
          found[1] = Math.min(found[1], y / height);
          found[2] = Math.max(found[2], x / width);
          found[3] = Math.max(found[3], y / height);
        }
      }
      return found;
    });
    // The letters fill the turned box except for its outer corners.
    ink.forEach((edge, i) => expect(Math.abs(edge - box[i])).toBeLessThan(0.03));
  });

  test("needs some text", async ({ page }) => {
    await open(page, 1);
    await page.getByRole("textbox", { name: "Text" }).fill("  ");
    await expect(page.getByText("Type some text first")).toBeVisible();
    await expect(button(page, "Save PDF")).toBeDisabled();
    await expect(marks(page)).toHaveCount(0);
  });

  test("cancelling a save keeps the settings", async ({ page }) => {
    await open(page, 1);
    await button(page, "Bottom right").click();
    // Hold back the watermark code and worker, so saving stays running until it is cancelled.
    await page.route("**/_next/static/**", () => {});
    await button(page, "Save PDF").click();
    await expect(page.getByRole("progressbar")).toBeVisible();
    await button(page, "Cancel").click();
    await expect(button(page, "Bottom right")).toHaveAttribute("aria-pressed", "true");
  });

  test("files that can't be used show clear errors", async ({ page }) => {
    await page.goto("/watermark-pdf/");
    const input = page.locator('input[type="file"]');
    await input.setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hello") });
    await expect(page.getByText("notes.txt is not a PDF. Choose a file that ends in .pdf.")).toBeVisible();
    await input.setInputFiles(corruptPdfFile("broken.pdf"));
    await expect(page.getByText("This file can't be read. It may be damaged. Choose a different file.")).toBeVisible();
    await button(page, "Choose a different file").click();
    await input.setInputFiles(pdfFile("report.pdf", 1));

    await radio(page, "Image").check();
    const image = page.getByTestId("watermark-image");
    await image.setInputFiles({ name: "a.gif", mimeType: "image/gif", buffer: Buffer.from("GIF89a") });
    await expect(page.getByText("a.gif is not a PNG or JPG image.")).toBeVisible();
    await image.setInputFiles({ name: "b.png", mimeType: "image/png", buffer: Buffer.from("not a picture") });
    await expect(page.getByText("b.png can't be opened.")).toBeVisible();
    await image.setInputFiles(LOGO);
    await expect(page.getByText("b.png can't be opened.")).toBeHidden();
    await expect(marks(page)).toHaveCount(1);
  });

  test("fits a phone screen, with the preview above the settings", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await page.goto("/watermark-pdf/");
    await page.locator('input[type="file"]').setInputFiles({ ...pdfFile("report.pdf"), buffer: makePdf("A", 2) });
    await expect(marks(page)).toHaveCount(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
    const above = (await preview(page).boundingBox())!;
    const below = (await page.getByRole("textbox", { name: "Text" }).boundingBox())!;
    expect(above.y + above.height).toBeLessThan(below.y);
    // It stays in view while the settings scroll.
    await slider(page, "Angle").scrollIntoViewIfNeeded();
    await expect(preview(page)).toBeInViewport();
  });
});
