import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { PDFDocument, PDFName, PDFRawStream } from "pdf-lib";
import { unzipSync } from "fflate";
import { photoPdf, sharedImagePdf } from "../lib/pdf/test-fixtures";
import { corruptPdfFile, pdfFile, watchConsole } from "./fixtures";
import { guardNetwork } from "./network-guard";

const PATH = "/compress-pdf/";

type Upload = { name: string; mimeType: string; buffer: Buffer };

/** Made once for each worker, because drawing the pictures takes a moment. */
let photos: Promise<Buffer> | undefined;
const photoFile = async (name = "scan.pdf"): Promise<Upload> => {
  photos ??= photoPdf({ pages: 2 }).then((bytes) => Buffer.from(bytes));
  return { name, mimeType: "application/pdf", buffer: await photos };
};

/** A PDF with 200 KB of attached noise, which can't be made smaller. */
async function stubbornFile(name: string, base?: Buffer): Promise<Upload> {
  const doc = base ? await PDFDocument.load(base) : await PDFDocument.create();
  if (!base) doc.addPage();
  let seed = 1;
  const noise = Uint8Array.from({ length: 200_000 }, () => (seed = (seed * 48_271) % 2_147_483_647) >> 8);
  await doc.attach(noise, "noise.bin");
  return { name, mimeType: "application/pdf", buffer: Buffer.from(await doc.save()) };
}

async function open(page: Page, ...files: Upload[]) {
  await page.goto(PATH);
  await page.locator('input[type="file"]').setInputFiles(files);
}

/**
 * Opens files where images can be compressed. Skips the test where the browser has no
 * OffscreenCanvas, such as Playwright's WebKit on Windows. Safari has it since version 16.4.
 */
async function openForImages(page: Page, ...files: Upload[]) {
  await page.goto(PATH);
  test.skip(!(await page.evaluate(() => "OffscreenCanvas" in window)), "this browser build can't save images again");
  await page.locator('input[type="file"]').setInputFiles(files);
}

/** Waits for a result. Compressing takes longer while other tests run at the same time. */
const finished = (page: Page, title: string) => expect(page.getByText(title, { exact: true })).toBeVisible({ timeout: 20_000 });

const level = (page: Page, name: string) => page.getByRole("radio", { name, exact: true });
const compressButton = (page: Page) => page.getByRole("button", { name: /^Compress PDFs?$/ });
const results = (page: Page) => page.getByRole("list", { name: "Results" }).getByRole("listitem");

async function download(page: Page, link: string | RegExp) {
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("link", { name: link }).first().click();
  const file = await downloadPromise;
  return { name: file.suggestedFilename(), bytes: new Uint8Array(await readFile((await file.path())!)) };
}

/** The size in pixels of every image, and the JPEG itself. */
async function imagesOf(bytes: Uint8Array) {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const images = doc.context
    .enumerateIndirectObjects()
    .map(([, object]) => object)
    .filter((o): o is PDFRawStream => o instanceof PDFRawStream && o.dict.get(PDFName.of("Subtype")) === PDFName.of("Image"));
  const size = (image: PDFRawStream, key: string) => Number(image.dict.lookup(PDFName.of(key))?.toString());
  return {
    pages: doc.getPageCount(),
    images: images.map((image) => ({ width: size(image, "Width"), height: size(image, "Height"), jpeg: image.contents })),
  };
}

/** The average colour of a JPEG, decoded by the browser under test. */
const averageColor = (page: Page, jpeg: Uint8Array) =>
  page.evaluate(async (data) => {
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/jpeg" }));
    const canvas = document.createElement("canvas");
    [canvas.width, canvas.height] = [bitmap.width, bitmap.height];
    const context = canvas.getContext("2d")!;
    context.drawImage(bitmap, 0, 0);
    const { data: pixels } = context.getImageData(0, 0, canvas.width, canvas.height);
    const sums = [0, 0, 0];
    for (let i = 0; i < pixels.length; i++) if (i % 4 < 3) sums[i % 4] += pixels[i];
    return sums.map((sum) => sum / (pixels.length / 4));
  }, Buffer.from(jpeg).toString("base64"));

test.describe("compress", () => {
  test("makes a scan smaller on the device and keeps its pages, colours and text", async ({ page, baseURL }) => {
    const errors = await watchConsole(page);
    const guard = guardNetwork(page, new URL(baseURL!).origin);
    const input = await photoFile();
    await openForImages(page, input);
    await expect(level(page, "Recommended")).toBeChecked();
    await compressButton(page).click();
    await finished(page, "Your PDF is smaller");
    await expect(page.getByText(/^\d+% smaller$/)).toBeVisible();

    const { name, bytes } = await download(page, "Download scan-compressed.pdf");
    expect(name).toBe("scan-compressed.pdf");
    expect(bytes.length).toBeLessThan(input.buffer.length * 0.7);
    const { pages, images } = await imagesOf(bytes);
    expect(pages).toBe(2);
    // The page is 595 points long, which is 1239 pixels at 150 dpi.
    expect(images.map(({ height }) => height)).toEqual([1239, 1239]);
    const before = await averageColor(page, (await imagesOf(input.buffer)).images[0].jpeg);
    const after = await averageColor(page, images[0].jpeg);
    after.forEach((value, i) => expect(Math.abs(value - before[i])).toBeLessThan(4));

    expect(guard.leaks(["scan"])).toEqual([]);
    expect(errors).toEqual([]);
    expect(await page.evaluate(() => [localStorage.length, sessionStorage.length, document.cookie])).toEqual([0, 0, ""]);
  });

  test("smallest is smaller than custom, and settings can be tried again", async ({ page }) => {
    await openForImages(page, await photoFile());
    await level(page, "Custom").check();
    await page.getByRole("slider", { name: "Image resolution" }).fill("200");
    await page.getByRole("slider", { name: "Image quality" }).fill("90");
    await compressButton(page).click();
    const custom = await imagesOf((await download(page, /^Download scan/)).bytes);
    expect(custom.images[0].height).toBe(1652);

    await page.getByRole("button", { name: "Try other settings" }).click();
    await expect(level(page, "Custom")).toBeChecked();
    await level(page, "Smallest").check();
    await compressButton(page).click();
    const smallest = await imagesOf((await download(page, /^Download scan/)).bytes);
    expect(smallest.images[0].height).toBe(793);
    expect(smallest.images[0].jpeg.length).toBeLessThan(custom.images[0].jpeg.length);
  });

  test("a stronger level also works after Light when all pages share one picture", async ({ page, baseURL }) => {
    const guard = guardNetwork(page, new URL(baseURL!).origin);
    const input = { name: "marked.pdf", mimeType: "application/pdf", buffer: Buffer.from(await sharedImagePdf(40)) };
    await openForImages(page, input);
    await level(page, "Light").check();
    await compressButton(page).click();
    await finished(page, "Your PDF is smaller");
    const light = await download(page, /^Download marked/);

    await page.getByRole("button", { name: "Start over" }).click();
    await page.locator('input[type="file"]').setInputFiles(input);
    await level(page, "Recommended").check();
    await compressButton(page).click();
    await finished(page, "Your PDF is smaller");
    const recommended = await download(page, /^Download marked/);
    expect(recommended.bytes.length).toBeLessThan(light.bytes.length);
    const { pages, images } = await imagesOf(recommended.bytes);
    expect(pages).toBe(40);
    expect(images).toHaveLength(1);
    expect(guard.leaks(["marked"])).toEqual([]);
  });

  test("meets a size limit, or says that it can't", async ({ page }) => {
    await openForImages(page, await photoFile());
    await level(page, "Target size").check();
    const limit = page.getByLabel("Largest size for each file, in MB");
    await limit.fill("zero");
    await expect(page.getByText("Enter a size from 0.1 to 300 MB")).toBeVisible();
    await expect(compressButton(page)).toBeDisabled();
    await limit.fill("0,3");
    await compressButton(page).click();
    const { bytes } = await download(page, /^Download scan/);
    expect(bytes.length).toBeLessThanOrEqual(300_000);
    await expect(page.getByText("We couldn't get this file down")).toHaveCount(0);
  });

  test("says clearly that a limit is out of reach, and offers the smallest version", async ({ page }) => {
    await openForImages(page, await stubbornFile("big.pdf", (await photoFile()).buffer));
    await level(page, "Target size").check();
    await page.getByLabel("Largest size for each file, in MB").fill("0.1");
    await compressButton(page).click();
    await finished(page, "Your PDF is still over 0.1 MB");
    await expect(page.getByText("Your PDF is smaller")).toHaveCount(0);
    await expect(page.getByText("We couldn't get this file down to 0.1 MB.")).toBeVisible();
    await expect(page.getByText("Done. 1 PDF is still over your size limit.")).toBeAttached();
    const { bytes } = await download(page, /^Download big/);
    expect(bytes.length).toBeGreaterThan(100_000);
  });

  test("mentions the limit for files that can't be made smaller at all", async ({ page }) => {
    await openForImages(page, await stubbornFile("noise.pdf"));
    await level(page, "Target size").check();
    await page.getByLabel("Largest size for each file, in MB").fill("0.1");
    await compressButton(page).click();
    await finished(page, "Your PDF is still over 0.1 MB");
    await expect(page.getByText("We couldn't get this file down to 0.1 MB.")).toBeVisible();
    await expect(page.getByText("A stronger level may still help.")).toHaveCount(0);
    await expect(page.getByRole("link", { name: /^Download/ })).toHaveCount(0);

    await page.getByRole("button", { name: "Try other settings" }).click();
    await page.locator('input[type="file"]').setInputFiles(pdfFile("small.pdf"));
    await compressButton(page).click();
    await finished(page, "1 of 2 PDFs is still over 0.1 MB");
    await expect(results(page).nth(0)).toContainText("Still over your limit");
    await expect(results(page).nth(1)).not.toContainText("Still over your limit");
  });

  test("makes images grey", async ({ page }) => {
    await openForImages(page, await photoFile());
    await page.getByRole("checkbox", { name: "Make images grey" }).check();
    await compressButton(page).click();
    const { images } = await imagesOf((await download(page, /^Download scan/)).bytes);
    const [red, green, blue] = await averageColor(page, images[0].jpeg);
    expect(Math.abs(red - green)).toBeLessThan(3);
    expect(Math.abs(green - blue)).toBeLessThan(3);
    expect(green).toBeGreaterThan(40);
  });

  test("compresses several files and packs a ZIP", async ({ page }) => {
    const input = await photoFile("a.pdf");
    await openForImages(page, input, await photoFile("b.pdf"));
    await page.locator('input[type="file"]').setInputFiles({ ...input });
    await expect(page.getByText("3 files,")).toBeVisible();
    await compressButton(page).click();
    await finished(page, "3 PDFs are smaller");
    await expect(results(page)).toHaveCount(3);

    const zip = await download(page, /^Download all as ZIP/);
    expect(zip.name).toBe("compressed-pdfs.zip");
    const entries = unzipSync(zip.bytes);
    expect(Object.keys(entries)).toEqual(["a-compressed.pdf", "b-compressed.pdf", "a-compressed (2).pdf"]);
    expect((await imagesOf(entries["b-compressed.pdf"])).pages).toBe(2);
  });

  test("one file that fails does not stop the others", async ({ page }) => {
    await openForImages(page, await photoFile("a.pdf"), await photoFile("b.pdf"));
    // qpdf can't be loaded for the first file (its loader tries twice), and can for the second.
    await page.route("**/qpdf.wasm", async (route) => {
      const second = await page.getByText("Compressing file 2 of 2").isVisible();
      return second ? route.continue() : route.abort();
    });
    await compressButton(page).click();
    await finished(page, "1 PDF is smaller");
    await expect(results(page).nth(0)).toContainText("The tool could not load.");
    await expect(results(page).nth(0).getByRole("link")).toHaveCount(0);
    await expect(results(page).nth(1).getByRole("link", { name: "Download b-compressed.pdf" })).toBeVisible();
  });

  test("explains files it can't use", async ({ page }) => {
    await open(page, { name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hello") }, corruptPdfFile("broken.pdf"));
    await expect(page.getByText("notes.txt is not a PDF, so it was not added.")).toBeVisible();
    await expect(page.getByText("This file can't be read. It may be damaged.")).toBeVisible();
    await expect(page.getByText("1 file can't be compressed. Remove it to continue.")).toBeVisible();
    await expect(compressButton(page)).toBeDisabled();
    await page.getByRole("button", { name: "Remove broken.pdf" }).click();
    await expect(page.getByRole("button", { name: "Select PDF files" })).toBeVisible();
  });

  test("refuses files over the limit", async ({ page }) => {
    await page.goto(PATH);
    await page.locator('input[type="file"]').evaluate((input: HTMLInputElement) => {
      const file = new File(["%PDF-1.7"], "huge.pdf", { type: "application/pdf" });
      Object.defineProperty(file, "size", { value: 301 * 1024 * 1024 });
      Object.defineProperty(input, "files", { value: [file] });
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await expect(page.getByText("huge.pdf was not added: the files together would be over 300 MB")).toBeVisible();
  });

  test("can be cancelled and tried again, and says when the tool can't load", async ({ page }) => {
    await openForImages(page, await photoFile());
    await level(page, "Smallest").check();
    await page.route("**/qpdf.wasm", () => {});
    await compressButton(page).click();
    await expect(page.getByRole("progressbar", { name: "Compressing your PDF" })).toBeVisible();
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(level(page, "Smallest")).toBeChecked();

    await page.unroute("**/qpdf.wasm");
    await page.route("**/qpdf.wasm", (route) => route.abort());
    await compressButton(page).click();
    await expect(page.getByRole("alert").filter({ hasText: "The tool could not load." })).toBeVisible();
    await page.unroute("**/qpdf.wasm");
    await compressButton(page).click();
    await finished(page, "Your PDF is smaller");
  });

  test("offers only Light where images can't be saved again", async ({ page }) => {
    await page.addInitScript(() => Reflect.deleteProperty(window, "OffscreenCanvas"));
    await open(page, pdfFile("a.pdf", 3));
    await expect(page.getByText("only Light is available")).toBeVisible();
    await expect(page.getByRole("radio")).toHaveCount(1);
    await expect(level(page, "Light")).toBeChecked();
    await compressButton(page).click();
    await expect(page.getByRole("link", { name: "Download a-compressed.pdf" })).toBeVisible();
  });

  test("Light keeps every page and works in every browser", async ({ page, baseURL }) => {
    const guard = guardNetwork(page, new URL(baseURL!).origin);
    await open(page, pdfFile("report.pdf", 30));
    await level(page, "Light").check();
    await compressButton(page).click();
    await finished(page, "Your PDF is smaller");
    const { bytes } = await download(page, "Download report-compressed.pdf");
    expect((await imagesOf(bytes)).pages).toBe(30);
    expect(guard.leaks(["report"])).toEqual([]);
  });

  for (const [width, columns] of [[360, 1], [1280, 5]] as const) {
    test(`the levels are equally wide at ${width} px, ${columns} in a row`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await openForImages(page, pdfFile("a-very-long-file-name-that-does-not-fit-on-a-small-phone.pdf"));
      const boxes = await page.getByRole("group", { name: "How small should it be?" }).locator("label").evaluateAll((labels) =>
        labels.map((label) => {
          const { top, width: size, height } = label.getBoundingClientRect();
          return { top: Math.round(top), size: Math.round(size), height };
        }),
      );
      expect(boxes).toHaveLength(5);
      expect(Math.max(...boxes.map((b) => b.size)) - Math.min(...boxes.map((b) => b.size))).toBeLessThanOrEqual(1);
      expect(new Set(boxes.map((b) => b.top)).size).toBe(5 / columns);
      for (const { height } of boxes) expect(height).toBeGreaterThanOrEqual(44);
      await compressButton(page).click();
      await expect(page.getByRole("button", { name: "Try other settings" })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    });
  }
});
