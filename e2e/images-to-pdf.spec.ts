import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { unzipSync } from "fflate";
import { PDFDocument } from "pdf-lib";
import { exifSegment, makePng, withSegments } from "../lib/pdf/test-fixtures";
import { watchConsole } from "./fixtures";
import { guardNetwork } from "./network-guard";

type ImageFile = { name: string; mimeType: string; buffer: Buffer };

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const radio = (page: Page, name: string) => page.getByRole("radio", { name, exact: true });
const perPage = (page: Page) => page.getByRole("textbox", { name: "Images per page" });
const size = (page: Page) => page.getByRole("combobox", { name: "Page size" });
const input = (page: Page) => page.locator('input[type="file"]');

const RED = [200, 30, 30];
const GREEN = [30, 150, 60];
const BLUE = [30, 60, 200];
const YELLOW = [240, 200, 40];

/** A picture drawn by the test's browser: red, green, blue and yellow quarters from the top left, row by row. */
async function picture(page: Page, name: string, width = 400, height = 300, type = "image/jpeg"): Promise<ImageFile> {
  const base64 = await page.evaluate(
    ([w, h, mime, colors]) => {
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const context = canvas.getContext("2d")!;
      colors.forEach((color, i) => {
        context.fillStyle = `rgb(${color.join()})`;
        context.fillRect((i % 2) * (w / 2), Math.floor(i / 2) * (h / 2), w / 2, h / 2);
      });
      return canvas.toDataURL(mime, 0.95).split(",")[1];
    },
    [width, height, type, [RED, GREEN, BLUE, YELLOW]] as const,
  );
  return { name, mimeType: type, buffer: Buffer.from(base64, "base64") };
}

/** A large photo with much detail, 3000 pixels wide. */
async function noise(page: Page): Promise<Buffer> {
  const base64 = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 3000;
    canvas.height = 2000;
    const context = canvas.getContext("2d")!;
    const pixels = context.createImageData(3000, 2000);
    let seed = 1;
    for (let i = 0; i < pixels.data.length; i++) {
      seed = (seed * 48271) % 2147483647;
      pixels.data[i] = i % 4 === 3 ? 255 : seed % 256;
    }
    context.putImageData(pixels, 0, 0);
    return canvas.toDataURL("image/jpeg", 0.8).split(",")[1];
  });
  return Buffer.from(base64, "base64");
}

/** A phone photo that lies on its side and says so in its details. */
const sideways = (file: ImageFile): ImageFile => ({ ...file, buffer: Buffer.from(withSegments(file.buffer, exifSegment(6))) });

const heic = (name: string): ImageFile => ({
  name,
  mimeType: "image/heic",
  buffer: Buffer.from("\0\0\0\x18ftypheic\0\0\0\0mif1heic not a real photo", "latin1"),
});

async function open(page: Page, files: ImageFile[]) {
  await input(page).setInputFiles(files);
  await expect(page.getByRole("button", { name: /^Create PDF/ })).toBeEnabled();
}

const names = (page: Page) =>
  page.getByRole("list", { name: "Images, in the order of the PDF" }).locator("p[title]").evaluateAll((all) => all.map((one) => one.getAttribute("title")));

async function create(page: Page, name: string | RegExp = /^Download /) {
  await page.getByRole("button", { name: /^Create PDF/ }).click();
  const link = page.getByRole("link", { name });
  await expect(link).toBeVisible();
  const promise = page.waitForEvent("download");
  await link.click();
  const file = await promise;
  return { fileName: file.suggestedFilename(), bytes: await readFile((await file.path())!) };
}

const pageSizes = async (bytes: Uint8Array) =>
  (await PDFDocument.load(bytes)).getPages().map((page) => [Math.round(page.getWidth()), Math.round(page.getHeight())]);

/** Colours of points on the first page, as pdf.js draws them: opens the PDF in the PDF to images tool. */
async function colorsOf(page: Page, bytes: Uint8Array, at: readonly (readonly [number, number])[]) {
  await page.goto("/pdf-to-images/");
  await input(page).setInputFiles({ name: "check.pdf", mimeType: "application/pdf", buffer: Buffer.from(bytes) });
  await button(page, "Convert to PNG").click();
  const link = page.getByRole("link", { name: /^Download/ }).first();
  await expect(link).toBeVisible();
  const promise = page.waitForEvent("download");
  await link.click();
  let png = await readFile((await (await promise).path())!);
  if (png.subarray(0, 2).toString() === "PK") png = Buffer.from(Object.values(unzipSync(png))[0]);
  return page.evaluate(
    async ([base64, points]) => {
      const data = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([data], { type: "image/png" }));
      const canvas = document.createElement("canvas");
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const context = canvas.getContext("2d")!;
      context.drawImage(bitmap, 0, 0);
      return points.map(([x, y]) => [...context.getImageData(Math.floor(x * bitmap.width), Math.floor(y * bitmap.height), 1, 1).data].slice(0, 3));
    },
    [png.toString("base64"), at] as const,
  );
}

const QUARTERS = [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]] as const;

const near = (colors: number[][], expected: number[][]) => {
  expect(colors).toHaveLength(expected.length);
  colors.forEach((color, i) =>
    color.forEach((value, k) => expect(Math.abs(value - expected[i][k]), `point ${i}: ${color.join()}`).toBeLessThanOrEqual(14)),
  );
};

test.describe("Images to PDF", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/images-to-pdf/");
  });

  test("makes one PDF, privately and without console errors", async ({ page, baseURL }) => {
    const guard = guardNetwork(page, new URL(baseURL!).origin);
    const consoleErrors = await watchConsole(page);
    await page.reload();

    await open(page, [
      await picture(page, "secret-a.jpg"),
      await picture(page, "secret-b.png", 300, 400, "image/png"),
      { name: "secret-c.png", mimeType: "image/png", buffer: Buffer.from(makePng({ width: 40, height: 40 })) },
    ]);
    await expect(page.getByText("3 images, 3 pages", { exact: true })).toBeVisible();
    const { fileName, bytes } = await create(page);
    expect(fileName).toBe("images.pdf");
    await expect(page.getByText(/^3 images, 3 pages, .* Hidden photo details/)).toBeVisible();
    expect(await pageSizes(bytes)).toEqual([[842, 631], [631, 842], [842, 842]]);

    await page.waitForLoadState("networkidle");
    expect(guard.leaks(["secret-"])).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test("shows a sideways photo upright and leaves out its hidden details", async ({ page }) => {
    const file = sideways(await picture(page, "photo.jpg"));
    await open(page, [file]);
    const { fileName, bytes } = await create(page);
    expect(fileName).toBe("photo.pdf");
    expect(await pageSizes(bytes)).toEqual([[631, 842]]);
    expect(bytes.includes("SECRET-PLACE")).toBe(false);
    near(await colorsOf(page, bytes, QUARTERS), [BLUE, RED, YELLOW, GREEN]);
  });

  test("rotates, and crops the image the way it is shown", async ({ page }) => {
    await open(page, [await picture(page, "photo.jpg")]);
    await button(page, "Rotate photo.jpg").click();
    await button(page, "Crop photo.jpg").click();
    const dialog = page.getByRole("dialog", { name: "Crop photo.jpg" });
    await expect(dialog.getByText("Keeps 300 × 400 px")).toBeVisible();
    // Turned, the quarters are blue, red, yellow, green. Keep the upper half, with the keyboard.
    const edge = dialog.getByRole("button", { name: "Bottom edge" });
    await edge.focus();
    for (let i = 0; i < 5; i++) await page.keyboard.press("Shift+ArrowUp");
    await expect(dialog.getByText("Keeps 300 × 200 px")).toBeVisible();
    await dialog.getByRole("button", { name: "Apply crop" }).click();
    await expect(dialog).toBeHidden();
    const { bytes } = await create(page);
    expect(await pageSizes(bytes)).toEqual([[842, 561]]);
    near(await colorsOf(page, bytes, QUARTERS), [BLUE, RED, BLUE, RED]);
  });

  test("crops by dragging, and can reset or cancel", async ({ page, isMobile }) => {
    test.skip(isMobile, "touch uses the same pointer events");
    await open(page, [await picture(page, "photo.png", 400, 300, "image/png")]);
    await button(page, "Crop photo.png").click();
    const corner = page.getByRole("button", { name: "Top left corner" });
    const from = (await corner.boundingBox())!;
    const to = (await page.getByRole("button", { name: "Bottom right corner" }).boundingBox())!;
    const middle = [(from.x + to.x) / 2 + 22, (from.y + to.y) / 2 + 22] as const;
    await page.mouse.move(from.x + 22, from.y + 22);
    await page.mouse.down();
    await page.mouse.move(...middle, { steps: 5 });
    await page.mouse.up();
    await expect(page.getByText(/Keeps (199|200|201) × (149|150|151) px/)).toBeVisible();
    await button(page, "Reset").click();
    await expect(page.getByText("Keeps 400 × 300 px")).toBeVisible();
    await page.mouse.move(from.x + 22, from.y + 22);
    await page.mouse.down();
    await page.mouse.move(middle[0] + 4, middle[1] + 4, { steps: 5 });
    await page.mouse.up();
    await button(page, "Apply crop").click();
    // Escape leaves the crop as it is.
    await button(page, "Crop photo.png").click();
    await page.keyboard.press("Escape");
    const { bytes } = await create(page);
    near(await colorsOf(page, bytes, QUARTERS), [YELLOW, YELLOW, YELLOW, YELLOW]);
  });

  test("opens WebP, GIF and BMP files", async ({ page }) => {
    const gif = Buffer.from("R0lGODdhAQABAIAAAAAAAAAAACwAAAAAAQABAAACAkQBADs=", "base64");
    const bmp = Buffer.alloc(58);
    bmp.write("BM");
    for (const [at, value] of [[2, 58], [10, 54], [14, 40], [18, 1], [22, 1]]) bmp.writeUInt32LE(value, at);
    bmp.writeUInt16LE(1, 26);
    bmp.writeUInt16LE(24, 28);
    // Safari can't write WebP, so this one was made elsewhere: a single pixel.
    const webp = Buffer.from("UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA", "base64");
    await open(page, [
      { name: "a.gif", mimeType: "image/gif", buffer: gif },
      { name: "b.bmp", mimeType: "image/bmp", buffer: bmp },
      { name: "c.webp", mimeType: "image/webp", buffer: webp },
    ]);
    expect(await pageSizes((await create(page)).bytes)).toEqual([[842, 842], [842, 842], [842, 842]]);
  });

  test("lays out several images on a page", async ({ page }) => {
    await open(page, [await picture(page, "a.jpg"), await picture(page, "b.jpg"), await picture(page, "c.jpg")]);
    await size(page).selectOption({ label: "Legal (8.5 × 14 in)" });
    await expect(page.getByText("3 images, 3 pages", { exact: true })).toBeVisible();
    await size(page).selectOption({ label: "Fit to image" });
    await button(page, "More images per page").click();
    await expect(perPage(page)).toHaveValue("2");
    await expect(size(page)).toHaveValue("a4");
    await expect(page.getByText("3 images, 2 pages", { exact: true })).toBeVisible();
    await expect(page.getByRole("img", { name: "Preview of page 1" })).toBeVisible();
    await button(page, "Next page").click();
    await expect(page.getByRole("img", { name: "Preview of page 2" })).toBeVisible();
    await radio(page, "Tall").check();
    await radio(page, "Large").check();
    const { bytes } = await create(page);
    expect(await pageSizes(bytes)).toEqual([[595, 842], [595, 842]]);
    // The margin is white, and the first image is in the upper half.
    near(await colorsOf(page, bytes, [[0.05, 0.5], [0.3, 0.2], [0.7, 0.2]]), [[255, 255, 255], RED, GREEN]);
  });

  test("checks the number of images per page", async ({ page }) => {
    await open(page, [await picture(page, "a.jpg")]);
    for (const text of ["0", "21", "", "x"]) {
      await perPage(page).fill(text);
      await expect(page.getByText("Use a whole number from 1 to 20.")).toBeVisible();
      await expect(button(page, "Create PDF")).toBeDisabled();
    }
    await perPage(page).fill("20");
    await expect(button(page, "Create PDF")).toBeEnabled();
    await expect(button(page, "More images per page")).toBeDisabled();
  });

  test("saves a PDF for each page in a ZIP file", async ({ page }) => {
    await open(page, [await picture(page, "same.jpg"), await picture(page, "same.png", 300, 400, "image/png")]);
    await radio(page, "Separate PDFs").check();
    await expect(page.getByText("2 images, 2 pages, 2 PDFs")).toBeVisible();
    const { fileName, bytes } = await create(page);
    expect(fileName).toBe("images-pdfs.zip");
    await expect(page.getByText("Your PDFs are ready", { exact: true })).toBeVisible();
    const files = unzipSync(bytes);
    expect(Object.keys(files)).toEqual(["same.pdf", "same (2).pdf"]);
    expect(await pageSizes(files["same (2).pdf"])).toEqual([[631, 842]]);
  });

  test("makes a smaller file, and goes back to the settings", async ({ page }) => {
    test.skip(!(await page.evaluate(() => "OffscreenCanvas" in window)), "this browser build can't save images again");
    await open(page, [{ name: "large.jpg", mimeType: "image/jpeg", buffer: await noise(page) }]);
    const original = await create(page);
    await button(page, "Change settings").click();
    await radio(page, "Smaller file").check();
    const small = await create(page);
    expect(await pageSizes(small.bytes)).toEqual(await pageSizes(original.bytes));
    const widths = async (bytes: Uint8Array) => {
      const doc = await PDFDocument.load(bytes);
      return doc.context.enumerateIndirectObjects().flatMap(([, object]) => /\/Width (\d+)/.exec(String((object as { dict?: unknown }).dict ?? ""))?.[1] ?? []);
    };
    expect(await widths(original.bytes)).toContain("3000");
    expect(await widths(small.bytes)).not.toContain("3000");
  });

  test("still crops where Web Workers can't draw, but offers only the original quality", async ({ page }) => {
    await page.addInitScript(() => Reflect.deleteProperty(window, "OffscreenCanvas"));
    await page.reload();
    await open(page, [await picture(page, "a.jpg")]);
    await expect(page.getByText("This browser is too old to make them smaller.")).toBeVisible();
    await expect(radio(page, "Smaller file")).toHaveCount(0);
    await button(page, "Crop a.jpg").click();
    const edge = page.getByRole("button", { name: "Right edge" });
    await edge.focus();
    for (let i = 0; i < 5; i++) await page.keyboard.press("Shift+ArrowLeft");
    await button(page, "Apply crop").click();
    const { bytes } = await create(page);
    expect(await pageSizes(bytes)).toEqual([[561, 842]]);
    near(await colorsOf(page, bytes, QUARTERS), [RED, RED, BLUE, BLUE]);
  });

  test("reorders with the menu and the keyboard, sorts and removes", async ({ page }) => {
    const first = await picture(page, "scan-10.jpg");
    await open(page, [first, { ...first, name: "scan-2.jpg" }, { ...first, name: "a.jpg" }]);
    await button(page, "More actions for a.jpg, position 3").click();
    await page.getByRole("menuitem", { name: "Move to start" }).click();
    await expect.poll(() => names(page)).toEqual(["a.jpg", "scan-10.jpg", "scan-2.jpg"]);

    const handle = button(page, "Drag to reorder a.jpg, position 1");
    await handle.focus();
    await page.keyboard.press("Space");
    await expect(page.locator('[id^="DndLiveRegion"]')).toContainText("a.jpg");
    await page.keyboard.press("ArrowRight");
    await expect(page.locator('[id^="DndLiveRegion"]')).toHaveText("a.jpg is over position 2 of 3.");
    await page.keyboard.press("Space");
    await expect.poll(() => names(page)).toEqual(["scan-10.jpg", "a.jpg", "scan-2.jpg"]);

    const sort = page.getByRole("combobox", { name: "Sort images" });
    await sort.selectOption({ label: "Name, A to Z" });
    await expect.poll(() => names(page)).toEqual(["a.jpg", "scan-2.jpg", "scan-10.jpg"]);
    await sort.selectOption({ label: "Name, Z to A" });
    await expect.poll(() => names(page)).toEqual(["scan-10.jpg", "scan-2.jpg", "a.jpg"]);
    await button(page, "Remove scan-2.jpg").click();
    await expect.poll(() => names(page)).toEqual(["scan-10.jpg", "a.jpg"]);
  });

  test("reorders with the mouse", async ({ page, isMobile }) => {
    test.skip(isMobile, "mouse drag is desktop-only; touch uses the same pointer sensor");
    const first = await picture(page, "a.jpg");
    await open(page, [first, { ...first, name: "b.jpg" }]);
    const from = (await button(page, "Drag to reorder a.jpg, position 1").boundingBox())!;
    const to = (await button(page, "Drag to reorder b.jpg, position 2").boundingBox())!;
    await page.mouse.move(from.x + 20, from.y + 20);
    await page.mouse.down();
    await page.mouse.move(from.x + 32, from.y + 20, { steps: 3 });
    await expect(page.locator('[id^="DndLiveRegion"]')).toContainText("a.jpg");
    await page.mouse.move(to.x + 20, to.y + 20, { steps: 10 });
    await expect(page.locator('[id^="DndLiveRegion"]')).toHaveText("a.jpg is over position 2 of 2.");
    await page.mouse.up();
    await expect.poll(() => names(page)).toEqual(["b.jpg", "a.jpg"]);
  });

  test("accepts dropped images", async ({ page }) => {
    const { buffer } = await picture(page, "a.jpg");
    const data = await page.evaluateHandle((base64) => {
      const transfer = new DataTransfer();
      transfer.items.add(new File([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], "dropped.jpg", { type: "image/jpeg" }));
      return transfer;
    }, buffer.toString("base64"));
    await button(page, "Select images").dispatchEvent("drop", { dataTransfer: data });
    await expect.poll(() => names(page)).toEqual(["dropped.jpg"]);
  });

  test("explains files that can't be used and keeps the others", async ({ page }) => {
    const alert = page.getByRole("alert").filter({ hasText: /\S/ });
    const good = await picture(page, "good.jpg");
    const damaged = { ...good, name: "damaged.jpg", buffer: Buffer.from("not an image") };
    await open(page, [good, heic("IMG_1.HEIC"), damaged]);
    await expect(alert).toContainText("IMG_1.HEIC can't be opened, because this browser doesn't support HEIC photos. Open this page in Safari");
    await expect(alert).toContainText("damaged.jpg can't be read.");
    await expect(alert).toContainText("Your other images were added.");
    expect(await names(page)).toEqual(["good.jpg"]);
    await input(page).setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hello") });
    await expect(alert).toContainText("notes.txt is not an image this tool can use");
  });

  test("can be cancelled and started over", async ({ page }) => {
    await page.addInitScript(() => {
      // The worker never answers, so the run lasts until it is cancelled.
      Worker.prototype.postMessage = () => {};
    });
    await page.reload();
    await open(page, [await picture(page, "a.jpg")]);
    await button(page, "Create PDF").click();
    await expect(page.getByRole("progressbar", { name: "Adding image 1 of 1" })).toBeVisible();
    await button(page, "Cancel").click();
    expect(await names(page)).toEqual(["a.jpg"]);
    await button(page, "Clear all").click();
    await expect(button(page, "Select images")).toBeVisible();
  });

  test("does not make a small screen scroll sideways", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    const first = await picture(page, `${"long-name-".repeat(9)}.jpg`);
    await open(page, [first, { ...first, name: "b.jpg" }]);
    const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(await overflow()).toBeLessThanOrEqual(0);
    await button(page, "Crop b.jpg").click();
    expect(await overflow()).toBeLessThanOrEqual(0);
  });
});
