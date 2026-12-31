import { readFile } from "node:fs/promises";
import { expect, test, type Download, type Page } from "@playwright/test";
import { unzipSync } from "fflate";
import { PDFDocument, PDFName, PDFString, degrees, rgb } from "pdf-lib";
import { corruptPdfFile, pdfFile, textPdfFile, watchConsole } from "./fixtures";
import { guardNetwork } from "./network-guard";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const radio = (page: Page, name: string) => page.getByRole("radio", { name, exact: true });
const field = (page: Page, name: string) => page.getByRole("textbox", { name, exact: true });
const check = (page: Page, name: string) => page.getByRole("checkbox", { name, exact: true });

async function open(page: Page, file: ReturnType<typeof pdfFile> = pdfFile("report.pdf", 3)) {
  await page.goto("/pdf-to-images/");
  await page.locator('input[type="file"]').setInputFiles(file);
  await expect(button(page, "Convert to PNG")).toBeEnabled();
}

async function download(page: Page, name: string | RegExp): Promise<{ file: Download; bytes: Buffer }> {
  const promise = page.waitForEvent("download");
  await page.getByRole("link", { name }).click();
  const file = await promise;
  return { file, bytes: await readFile((await file.path())!) };
}

/** Opens an image in the browser. `at` gives the colour and opacity of points, as fractions of its size. */
async function look(page: Page, bytes: Uint8Array, at: readonly (readonly [number, number])[] = []) {
  return page.evaluate(
    async ([base64, points]) => {
      const data = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([data], { type: data[0] === 0x89 ? "image/png" : "image/jpeg" }));
      const canvas = document.createElement("canvas");
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const context = canvas.getContext("2d")!;
      context.drawImage(bitmap, 0, 0);
      return {
        size: [bitmap.width, bitmap.height],
        colors: points.map(([x, y]) => [
          ...context.getImageData(Math.floor(x * bitmap.width), Math.floor(y * bitmap.height), 1, 1).data,
        ]),
      };
    },
    [Buffer.from(bytes).toString("base64"), at] as const,
  );
}

const near = (color: number[], expected: number[]) =>
  color.forEach((value, i) => expect(Math.abs(value - expected[i])).toBeLessThanOrEqual(6));

// The fixture's pages have a green band at the top quarter, on white paper.
const BAND = [0.97, 0.15] as const;
const PAPER = [0.5, 0.6] as const;
const GREEN = [26, 128, 77, 255];
const WHITE = [255, 255, 255, 255];

test.describe("PDF to images", () => {
  test("makes a PNG of every page, privately and without console errors", async ({ page, baseURL }) => {
    const guard = guardNetwork(page, new URL(baseURL!).origin);
    const consoleErrors = await watchConsole(page);
    await open(page);
    await expect(page.getByText("Page 1: 1,240 × 1,754 px · 150 DPI")).toBeVisible();
    await expect(page.getByText("Makes 3 images, also as one ZIP")).toBeVisible();
    await button(page, "Convert to PNG").click();
    await expect(page.getByRole("heading", { name: "Your 3 images are ready" })).toBeVisible();

    const { file, bytes } = await download(page, /^Download all as ZIP/);
    expect(file.suggestedFilename()).toBe("report-images.zip");
    const files = unzipSync(bytes);
    expect(Object.keys(files)).toEqual(["report-page-1.png", "report-page-2.png", "report-page-3.png"]);
    const { size, colors } = await look(page, files["report-page-2.png"], [BAND, PAPER]);
    expect(size).toEqual([1240, 1754]);
    near(colors[0], GREEN);
    near(colors[1], WHITE);
    // The resolution, so it prints at the right size: 150 dpi is 5,906 dots per metre.
    expect(Buffer.from(files["report-page-2.png"]).subarray(37, 50).toString("hex")).toBe("70485973000017120000171201");

    const single = await download(page, "Download report-page-2.png");
    expect(single.bytes.equals(Buffer.from(files["report-page-2.png"]))).toBe(true);

    await page.waitForLoadState("networkidle");
    expect(guard.leaks(["report", "REPORT"])).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test("chosen pages as JPG, then other settings for the same file", async ({ page }) => {
    await open(page);
    await button(page, "Page 3").click();
    await expect(field(page, "Pages")).toHaveValue("3");
    await radio(page, "JPG").check();
    await expect(check(page, "Transparent background")).toBeDisabled();
    await radio(page, "Screen").check();
    await expect(page.getByText("Makes 1 image", { exact: true })).toBeVisible();
    await button(page, "Convert to JPG").click();
    const { file, bytes } = await download(page, "Download report-page-3.jpg");
    expect(file.suggestedFilename()).toBe("report-page-3.jpg");
    const { size, colors } = await look(page, bytes, [BAND, PAPER]);
    expect(size).toEqual([793, 1123]);
    near(colors[0], GREEN);
    near(colors[1], WHITE);
    expect(bytes.subarray(6, 10).toString("latin1")).toBe("JFIF");
    expect([bytes[13], bytes.readUInt16BE(14), bytes.readUInt16BE(16)]).toEqual([1, 96, 96]);

    await button(page, "Change settings").click();
    await expect(field(page, "Pages")).toHaveValue("3");
    await expect(radio(page, "JPG")).toBeChecked();
    await page.getByRole("slider", { name: "JPG quality" }).fill("10");
    await button(page, "Convert to JPG").click();
    const smaller = await download(page, "Download report-page-3.jpg");
    expect(smaller.bytes.length).toBeLessThan(bytes.length);

    await button(page, "Start over").click();
    await expect(button(page, "Select a PDF file")).toBeVisible();
  });

  test("custom width and DPI, and numbers that can't be used", async ({ page }) => {
    await open(page, pdfFile("report.pdf", 1));
    await radio(page, "Custom").check();
    const width = field(page, "Width in pixels");
    await width.fill("99999");
    await expect(page.getByText("Use a whole number from 16 to 8000.")).toBeVisible();
    await expect(page.getByText("Fix the resolution first")).toBeVisible();
    await expect(button(page, "Convert to PNG")).toBeDisabled();
    await width.fill("500");
    await expect(page.getByText("Page 1: 500 × 708 px")).toBeVisible();
    // The box lines up with the pill above it.
    const [pill, box] = [await page.locator("label", { hasText: "Print" }).boundingBox(), await width.boundingBox()];
    expect(Math.abs(pill!.x - box!.x)).toBeLessThan(1);
    expect(Math.abs(pill!.width - box!.width)).toBeLessThan(1);
    await button(page, "Convert to PNG").click();
    expect((await look(page, (await download(page, /^Download report/)).bytes)).size).toEqual([500, 708]);

    await button(page, "Change settings").click();
    await page.getByRole("combobox", { name: "Set by" }).selectOption("DPI");
    await field(page, "DPI").fill("72");
    await button(page, "Convert to PNG").click();
    expect((await look(page, (await download(page, /^Download report/)).bytes)).size).toEqual([595, 842]);
  });

  test("joins pages into one long image, and says how many fit", async ({ page }) => {
    await open(page, pdfFile("report.pdf", 40));
    await radio(page, "Long image").check();
    await expect(page.getByText(/^One long image can hold the first \d+ pages at this resolution/)).toBeVisible();
    await expect(button(page, "Convert to PNG")).toBeDisabled();
    await field(page, "Pages").fill("2-3");
    await radio(page, "Screen").check();
    await expect(page.getByText("One image: 793 × 2,244 px")).toBeVisible();
    await expect(page.getByText("2 pages in 1 image")).toBeVisible();
    await button(page, "Convert to PNG").click();
    await expect(page.getByRole("heading", { name: "Your image is ready" })).toBeVisible();
    // The preview shows only the top at first. The keyboard can open all of it.
    const preview = button(page, "Whole image preview");
    const frameHeight = async () => (await preview.locator("..").boundingBox())!.height;
    expect(await frameHeight()).toBeLessThanOrEqual(320);
    await preview.focus();
    await page.keyboard.press("Enter");
    await expect(preview).toHaveAttribute("aria-expanded", "true");
    expect(await frameHeight()).toBeGreaterThan(500);
    await page.keyboard.press("Enter");
    expect(await frameHeight()).toBeLessThanOrEqual(320);
    const { file, bytes } = await download(page, "Download report.png");
    expect(file.suggestedFilename()).toBe("report.png");
    const { size, colors } = await look(page, bytes, [[0.97, 0.075], [0.5, 0.3], [0.97, 0.575], [0.5, 0.8]]);
    expect(size).toEqual([793, 2244]);
    near(colors[0], GREEN);
    near(colors[1], WHITE);
    near(colors[2], GREEN);
    near(colors[3], WHITE);
  });

  for (const layout of ["Image per page", "Long image"]) {
    test(`black and white on a transparent background: ${layout}`, async ({ page }) => {
      await open(page, pdfFile("report.pdf", 1));
      await radio(page, "Screen").check();
      await radio(page, layout).check();
      await check(page, "Black and white").check();
      await check(page, "Transparent background").check();
      await button(page, "Convert to PNG").click();
      const { colors } = await look(page, (await download(page, /^Download report/)).bytes, [BAND, PAPER]);
      near(colors[0], [92, 92, 92, 255]);
      expect(colors[1][3]).toBe(0);
    });
  }

  test("pages look as on screen: turned, cropped, and with notes and layers that don't print", async ({ page }) => {
    const doc = await PDFDocument.create();
    const sheet = doc.addPage([400, 600]);
    sheet.setCropBox(100, 100, 200, 400);
    sheet.setRotation(degrees(90));
    sheet.drawRectangle({ x: 100, y: 100, width: 200, height: 100, color: rgb(0, 0, 1) });
    // A red box as an annotation without the "print" flag, and a green one that is only for paper.
    const box = (color: string, y: number, flags: number) => {
      const look = doc.context.stream(`${color} rg 0 0 200 100 re f`, { Type: "XObject", Subtype: "Form", BBox: [0, 0, 200, 100] });
      return doc.context.register(
        doc.context.obj({ Type: "Annot", Subtype: "Square", Rect: [100, y, 300, y + 100], F: flags, AP: { N: doc.context.register(look) } }),
      );
    };
    sheet.node.set(PDFName.of("Annots"), doc.context.obj([box("1 0 0", 400, 0), box("0 1 0", 250, 4 | 32)]));
    // A yellow box on a layer that is only for the screen.
    const usage = { View: { ViewState: "ON" }, Print: { PrintState: "OFF" } };
    const layer = doc.context.register(doc.context.obj({ Type: "OCG", Name: PDFString.of("Screen"), Usage: usage }));
    doc.catalog.set(PDFName.of("OCProperties"), doc.context.obj({ OCGs: [layer], D: {} }));
    sheet.node.normalize();
    sheet.node.Resources()!.set(PDFName.of("Properties"), doc.context.obj({ Screen: layer }));
    sheet.node.addContentStream(doc.context.register(doc.context.stream("/OC /Screen BDC 1 1 0 rg 100 350 200 50 re f EMC")));
    await open(page, { name: "report.pdf", mimeType: "application/pdf", buffer: Buffer.from(await doc.save()) });
    await radio(page, "Screen").check();
    await button(page, "Convert to PNG").click();
    const { size, colors } = await look(page, (await download(page, /^Download report/)).bytes, [[0.1, 0.5], [0.5, 0.5], [0.9, 0.5], [0.69, 0.5]]);
    expect(size).toEqual([533, 267]);
    near(colors[0], [0, 0, 255, 255]);
    near(colors[1], WHITE);
    near(colors[2], [255, 0, 0, 255]);
    near(colors[3], [255, 255, 0, 255]);
  });

  test("copies an image, as PNG", async ({ page, context, browserName }) => {
    test.skip(browserName !== "chromium", "only Chromium lets tests read the clipboard");
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await open(page);
    await radio(page, "JPG").check();
    await radio(page, "Screen").check();
    await button(page, "Convert to JPG").click();
    await button(page, "Copy report-page-2.jpg").click();
    await expect(button(page, "Copied report-page-2.jpg")).toBeVisible();
    const size = await page.evaluate(async () => {
      const [item] = await navigator.clipboard.read();
      const bitmap = await createImageBitmap(await item.getType("image/png"));
      return [bitmap.width, bitmap.height];
    });
    expect(size).toEqual([793, 1123]);
  });

  test("a refused copy says what to do", async ({ page }) => {
    await page.addInitScript(() => {
      const write = () => Promise.reject(new DOMException("refused", "NotAllowedError"));
      Object.defineProperty(navigator, "clipboard", { value: { write } });
    });
    await open(page, pdfFile("report.pdf", 1));
    await button(page, "Convert to PNG").click();
    await button(page, "Copy").click();
    await expect(page.getByText("Your browser didn't allow copying the image. Download it instead.")).toBeVisible();
  });

  test("cancelling keeps the settings", async ({ page }) => {
    await open(page);
    await radio(page, "Print").check();
    // Hold back the conversion code, so it stays running until it is cancelled.
    await page.route("**/_next/static/**", () => {});
    await button(page, "Convert to PNG").click();
    await expect(page.getByRole("progressbar", { name: "Making image 1 of 3" })).toBeVisible();
    await button(page, "Cancel").click();
    await expect(radio(page, "Print")).toBeChecked();
  });

  test("cancelling stops pages that are being drawn", async ({ page }) => {
    await open(page, pdfFile("report.pdf", 60));
    await radio(page, "Print").check();
    await button(page, "Convert to PNG").click();
    await expect(page.getByRole("progressbar", { name: /^Making image [2-9] of 60/ })).toBeVisible();
    await button(page, "Cancel").click();
    await field(page, "Pages").fill("60");
    await button(page, "Convert to PNG").click();
    await expect(page.getByRole("link", { name: "Download report-page-60.png" })).toBeVisible();
  });

  test("files that can't be used show clear errors", async ({ page }) => {
    await page.goto("/pdf-to-images/");
    const input = page.locator('input[type="file"]');
    await input.setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hello") });
    await expect(page.getByText("notes.txt is not a PDF. Choose a file that ends in .pdf.")).toBeVisible();
    await input.setInputFiles(corruptPdfFile("broken.pdf"));
    await expect(page.getByText("This file can't be read. It may be damaged. Choose a different file.")).toBeVisible();
    await button(page, "Choose a different file").click();
    await input.setInputFiles(textPdfFile("locked.pdf", [["Do not copy"]], { forbidCopy: true }));
    await expect(page.getByText("This PDF has restrictions that stop it from being changed or copied.")).toBeVisible();
    await expect(button(page, "Convert to PNG")).toHaveCount(0);
  });

  test("works with the keyboard", async ({ page }) => {
    await open(page);
    await radio(page, "PNG").focus();
    await page.keyboard.press("ArrowRight");
    await expect(radio(page, "JPG")).toBeChecked();
    await button(page, "Page 2").focus();
    await page.keyboard.press("Space");
    await expect(field(page, "Pages")).toHaveValue("2");
    await button(page, "Convert to JPG").focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("link", { name: "Download report-page-2.jpg" })).toBeVisible();
  });

  test("fits a phone screen, with two pills of equal width in a row", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await open(page);
    await radio(page, "Custom").check();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    const box = async (name: string) => (await page.locator("label", { has: radio(page, name) }).boundingBox())!;
    const boxes = await Promise.all(["Screen", "Standard", "Print", "Custom", "Image per page", "Long image"].map(box));
    for (const { width, height } of boxes) {
      expect(Math.abs(width - boxes[0].width)).toBeLessThan(1);
      expect(height).toBeLessThan(50);
    }
    expect(boxes[0].y).toBe(boxes[1].y);
    expect(boxes[2].y).toBeGreaterThan(boxes[0].y);
    await button(page, "Convert to PNG").click();
    await expect(page.getByRole("heading", { name: "Your 3 images are ready" })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  });

  test("on phones, pages that are too large are made smaller", async ({ page, isMobile }) => {
    test.skip(!isMobile, "computers allow larger images");
    await open(page, pdfFile("report.pdf", 1));
    await radio(page, "Custom").check();
    await field(page, "Width in pixels").fill("8000");
    await expect(page.getByText("1 page would be too large for this device, so its image is made smaller to fit.")).toBeVisible();
    await button(page, "Convert to PNG").click();
    const { size } = await look(page, (await download(page, /^Download report/)).bytes);
    expect(size[0] * size[1]).toBeGreaterThan(16_000_000);
    expect(size[0] * size[1]).toBeLessThan(16_777_216);
  });
});
