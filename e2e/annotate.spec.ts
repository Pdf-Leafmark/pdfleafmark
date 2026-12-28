import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNumber, degrees } from "pdf-lib";
import { corruptPdfFile, pdfFile, textPdfFile, watchConsole } from "./fixtures";
import { guardNetwork } from "./network-guard";

/** A 2x1 pixel PNG. */
const PICTURE = {
  name: "secret-photo.png",
  mimeType: "image/png",
  buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAEUlEQVR4nGOQ9bvxX9bvBgMAECwDhszkBKwAAAAASUVORK5CYII=", "base64"),
};

/** The first line of a page is drawn 82 points from the top, the next ones 18 points further down. */
const LINES = ["The garden opens at nine", "Tickets are free for children"];
const WIDTH = 595;

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const tool = (page: Page, name: string) => page.getByRole("group", { name: "Tools" }).getByRole("button", { name, exact: true });
const action = (page: Page, name: string) =>
  page.getByRole("group", { name: "Changes" }).getByRole("button", { name, exact: true });
const sheet = (page: Page) => page.getByTestId("annotate-sheet");
const items = (page: Page, kind?: string) => sheet(page).locator(kind ? `[data-kind="${kind}"]` : "[data-item]");
const card = (page: Page) => page.getByRole("group", { name: "Note card" });

async function open(page: Page, pages: readonly (readonly string[])[] = [LINES]) {
  await page.goto("/annotate-pdf/");
  await page.locator('input[type="file"]').setInputFiles(textPdfFile("report.pdf", pages));
  await expect(sheet(page)).toBeVisible();
  await page.getByRole("group", { name: "Page 1" }).scrollIntoViewIfNeeded();
}

/** Turns a point on the page into a point on the screen. */
async function onScreen(page: Page, x: number, y: number) {
  await page.getByRole("group", { name: /^Page \d/ }).scrollIntoViewIfNeeded();
  const box = (await sheet(page).boundingBox())!;
  const scale = box.width / WIDTH;
  return { x: box.x + x * scale, y: box.y + y * scale };
}

async function press(page: Page, x: number, y: number) {
  const at = await onScreen(page, x, y);
  await page.mouse.click(at.x, at.y);
}

async function drag(page: Page, from: [number, number], to: [number, number]) {
  const a = await onScreen(page, ...from);
  const b = await onScreen(page, ...to);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 3 });
  await page.mouse.move(b.x, b.y, { steps: 3 });
  await page.mouse.up();
}

/** Saves, downloads, and returns the new PDF's bytes. */
async function save(page: Page) {
  await button(page, "Save PDF").click();
  await expect(page.getByText("Your PDF is ready")).toBeVisible();
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download report-annotated.pdf" }).click();
  return new Uint8Array(await readFile((await (await downloadPromise).path())!));
}

/** The annotations of a page: type, rectangle measured from the top left, and text. */
async function annotations(bytes: Uint8Array, index = 0) {
  const sheet = (await PDFDocument.load(bytes)).getPage(index);
  const list = sheet.node.Annots();
  return Array.from({ length: list?.size() ?? 0 }, (_, i) => {
    const dict = list!.lookup(i, PDFDict);
    const [left, bottom, right, top] = dict.lookup(PDFName.of("Rect"), PDFArray).asArray().map((n) => (n as PDFNumber).asNumber());
    return {
      type: dict.lookup(PDFName.of("Subtype"), PDFName).decodeText(),
      box: { x: left, y: sheet.getHeight() - top, width: right - left, height: top - bottom },
      text: dict.lookupMaybe(PDFName.of("Contents"), PDFHexString)?.decodeText(),
      opacity: dict.lookupMaybe(PDFName.of("CA"), PDFNumber)?.asNumber(),
    };
  });
}

const types = async (bytes: Uint8Array, index = 0) => (await annotations(bytes, index)).map((a) => a.type);

test.describe("annotate", () => {
  test("adds marks and drawings and saves them", async ({ page }) => {
    const consoleErrors = await watchConsole(page);
    await open(page);
    await expect(button(page, "Save PDF")).toBeDisabled();
    await expect(page.getByText("Drag across the words.")).toBeVisible();

    await drag(page, [95, 78], [120, 78]);
    await tool(page, "Underline").click();
    await drag(page, [65, 96], [100, 96]);
    await tool(page, "Strikeout").click();
    await drag(page, [150, 96], [170, 96]);
    await tool(page, "Pen").click();
    await drag(page, [60, 130], [140, 150]);
    for (const [name, x] of [["Rectangle", 160], ["Ellipse", 240], ["Line", 320], ["Arrow", 400]] as const) {
      await tool(page, name).click();
      await drag(page, [x, 130], [x + 60, 170]);
      await expect(tool(page, "Select")).toHaveAttribute("aria-pressed", "true");
    }
    await expect(page.getByText("8 annotations added")).toBeVisible();
    expect(await types(await save(page))).toEqual([
      "Highlight", "Underline", "StrikeOut", "Ink", "Square", "Circle", "Line", "Line",
    ]);
    expect(consoleErrors).toEqual([]);
  });

  test("adds text, images, signatures and notes, privately and without console errors", async ({ page, baseURL }) => {
    const guard = guardNetwork(page, new URL(baseURL!).origin);
    const consoleErrors = await watchConsole(page);
    await open(page);
    await drag(page, [95, 78], [120, 78]);
    await tool(page, "Text").click();
    await press(page, 60, 200);
    await page.getByRole("textbox", { name: "Text", exact: true }).fill("Secret words\nগোপন");
    await tool(page, "Image").click();
    await page.getByTestId("annotate-image").setInputFiles(PICTURE);
    await expect(items(page, "image")).toHaveCount(1);
    await tool(page, "Signature").click();
    await button(page, "Create a signature").click();
    await page.getByRole("radio", { name: "Type", exact: true }).check();
    await page.getByRole("textbox", { name: "Your name" }).fill("Secret Signer");
    await button(page, "Use signature").click();
    await expect(items(page, "signature")).toHaveCount(1);
    await tool(page, "Note").click();
    await press(page, 300, 90);
    await page.getByRole("textbox", { name: "Note text" }).fill("Secret note");
    await button(page, "Done").click();
    await expect(page.getByText("5 annotations added")).toBeVisible();

    const saved = await annotations(await save(page));
    expect(saved.map((a) => a.type)).toEqual([
      "Highlight", "FreeText", "Stamp", "Stamp", "Text", "Popup",
    ]);
    expect(saved[1].text).toBe("Secret words\nগোপন");
    expect(saved[4].text).toBe("Secret note");

    await page.waitForLoadState("networkidle");
    expect(guard.leaks(["Secret", "secret-photo", "report", "garden"])).toEqual([]);
    expect(consoleErrors).toEqual([]);
    const stored = await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, document.cookie]));
    expect(stored).not.toMatch(/secret|report|garden/i);

    await button(page, "Keep editing").click();
    await expect(items(page)).toHaveCount(5);
  });

  test("highlights snap to words, over several lines", async ({ page }) => {
    await open(page);
    // From inside "garden" to inside "are" on the next line.
    await drag(page, [100, 78], [112, 96]);
    await expect(items(page, "highlight").locator("rect")).toHaveCount(2);
    const [{ box }] = await annotations(await save(page));
    // "garden" starts after "The " and the mark reaches the end of the first line.
    expect(box.x).toBeCloseTo(60, 0);
    expect(box.x + box.width).toBeGreaterThan(200);
    expect(box.y).toBeGreaterThan(65);
    expect(box.y + box.height).toBeLessThan(108);
  });

  test("on a scan, a mark is a box that can be moved", async ({ page }) => {
    await open(page, [[]]);
    await expect(page.getByText("This page has no selectable text")).toBeVisible();
    await drag(page, [100, 100], [200, 120]);
    await tool(page, "Select").click();
    await drag(page, [150, 110], [170, 150]);
    const [{ type, box }] = await annotations(await save(page));
    expect(type).toBe("Highlight");
    expect(box.x).toBeCloseTo(120, -1);
    expect(box.y).toBeCloseTo(140, -1);
    expect(box.width).toBeCloseTo(100, -1);
  });

  test("undo, redo and delete, with buttons and keys", async ({ page }) => {
    await open(page);
    await expect(action(page, "Undo")).toBeDisabled();
    await expect(action(page, "Delete")).toBeDisabled();
    await tool(page, "Rectangle").click();
    await drag(page, [100, 150], [200, 200]);
    // It is selected and focused, so the keyboard works right away.
    await page.keyboard.press("Delete");
    await expect(items(page)).toHaveCount(0);
    await page.keyboard.press("Control+z");
    await expect(items(page)).toHaveCount(1);
    await action(page, "Undo").click();
    await expect(items(page)).toHaveCount(0);
    await expect(action(page, "Undo")).toBeDisabled();
    await action(page, "Redo").click();
    await expect(items(page)).toHaveCount(1);

    await tool(page, "Select").click();
    await press(page, 100, 175);
    await page.getByRole("group", { name: "Selected annotation" }).getByRole("button", { name: "Delete" }).click();
    await expect(items(page)).toHaveCount(0);
    await page.keyboard.press("Control+z");
    await press(page, 100, 175);
    await action(page, "Delete").click();
    await expect(items(page)).toHaveCount(0);
  });

  test("undo shows the page that changed", async ({ page }) => {
    await open(page, [LINES, LINES]);
    await drag(page, [95, 78], [120, 78]);
    await button(page, "Next page").click();
    await expect(page.getByRole("group", { name: "Page 2" })).toBeVisible();
    await expect(items(page)).toHaveCount(0);
    await action(page, "Undo").click();
    await expect(page.getByRole("group", { name: "Page 1" })).toBeVisible();
    await action(page, "Redo").click();
    await button(page, "Next page").click();
    await expect(sheet(page)).toBeVisible();
    await tool(page, "Pen").click();
    await drag(page, [100, 200], [150, 220]);
    const bytes = await save(page);
    expect([await types(bytes, 0), await types(bytes, 1)]).toEqual([["Highlight"], ["Ink"]]);
  });

  test("a note's icon and card move separately", async ({ page }) => {
    await open(page);
    await tool(page, "Note").click();
    await press(page, 100, 78);
    await page.getByRole("textbox", { name: "Note text" }).fill("Which garden?");
    const cardAt = async () => (await card(page).boundingBox())!;
    const iconAt = async () => (await items(page, "note").locator("path").first().boundingBox())!;

    const [card1, icon1] = [await cardAt(), await iconAt()];
    const grip = (await page.getByRole("button", { name: /^Move note card/ }).boundingBox())!;
    await page.mouse.move(grip.x + 30, grip.y + 20);
    await page.mouse.down();
    await page.mouse.move(grip.x + 50, grip.y + 60, { steps: 4 });
    await page.mouse.up();
    const [card2, icon2] = [await cardAt(), await iconAt()];
    expect(card2.x - card1.x).toBeCloseTo(20, 0);
    expect(card2.y - card1.y).toBeCloseTo(40, 0);
    expect(icon2).toEqual(icon1);

    // The icon moves with a drawing tool active too.
    await tool(page, "Highlight").click();
    await drag(page, [100, 78], [60, 60]);
    expect(await iconAt()).not.toEqual(icon2);
    await expect(items(page, "highlight")).toHaveCount(0);
    await items(page, "note").press("Enter");
    const card3 = await cardAt();
    expect(card3.x).toBeCloseTo(card2.x, 0);
    expect(card3.y).toBeCloseTo(card2.y, 0);
    await button(page, "Done").click();

    const [icon, popup] = await annotations(await save(page));
    expect([icon.type, icon.text, popup.type]).toEqual(["Text", "Which garden?", "Popup"]);
    expect(popup.box.x).toBeGreaterThan(icon.box.x + 30);
  });

  test("opacity of notes and images, as one undo step", async ({ page }) => {
    await open(page);
    const opacity = page.getByRole("slider", { name: "Opacity" });
    await tool(page, "Image").click();
    await page.getByTestId("annotate-image").setInputFiles(PICTURE);
    await expect(items(page, "image")).toHaveCount(1);
    await opacity.fill("60");
    await opacity.fill("40");
    await expect(items(page, "image").locator("image")).toHaveAttribute("opacity", "0.4");
    await action(page, "Undo").click();
    await expect(items(page, "image").locator("image")).toHaveAttribute("opacity", "1");
    await action(page, "Redo").click();
    await tool(page, "Note").click();
    await opacity.fill("30");
    await press(page, 100, 78);
    await button(page, "Done").click();
    const saved = await annotations(await save(page));
    expect(saved.map((a) => a.opacity)).toEqual([0.4, 0.3, undefined]);
  });

  test("text can be styled, edited, and disappears when it is empty", async ({ page }) => {
    await open(page);
    await tool(page, "Text").click();
    await press(page, 60, 150);
    const field = page.getByRole("textbox", { name: "Text", exact: true });
    await field.fill("Hello");
    await page.getByRole("combobox", { name: "Font" }).selectOption("Lora");
    await button(page, "Bold").click();
    await page.getByRole("textbox", { name: "Colour code" }).fill("#c026d3");
    await expect(field).toHaveValue("Hello");
    await field.press("Escape");
    const words = items(page, "text").locator("text");
    await expect(words).toHaveText("Hello");
    await expect(words).toHaveAttribute("fill", "#c026d3");
    await expect(words).toHaveAttribute("font-weight", "700");
    await page.keyboard.press("Enter");
    await field.fill("");
    await field.press("Escape");
    await expect(items(page)).toHaveCount(0);
    await action(page, "Undo").click();
    await expect(words).toHaveText("Hello");
  });

  test("an empty text right after a style change leaves nothing behind", async ({ page }) => {
    await open(page);
    await tool(page, "Rectangle").click();
    await drag(page, [100, 150], [200, 200]);
    await page.getByRole("radio", { name: "Blue", exact: true }).check();
    await tool(page, "Text").click();
    await button(page, "Add to page").click();
    await page.getByRole("textbox", { name: "Text", exact: true }).press("Escape");
    await expect(items(page)).toHaveCount(1);
    await expect(items(page, "rectangle").locator("path").last()).toHaveAttribute("stroke", "#1d4ed8");
    await action(page, "Undo").click();
    await expect(items(page, "rectangle").locator("path").last()).toHaveAttribute("stroke", "#dc2626");
  });

  test("an opened text or note can be typed in right away", async ({ page }) => {
    await open(page);
    await tool(page, "Text").click();
    await press(page, 60, 200);
    const text = page.getByRole("textbox", { name: "Text", exact: true });
    await expect(text).toBeFocused();
    await page.keyboard.type("Hello");
    await expect(text).toHaveValue("Hello");
    await page.keyboard.press("Escape");
    await expect(items(page, "text")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(text).toBeFocused();
    await page.keyboard.press("Escape");

    await tool(page, "Note").click();
    await press(page, 100, 78);
    const note = page.getByRole("textbox", { name: "Note text" });
    await expect(note).toBeFocused();
    await page.keyboard.type("Hi");
    await expect(note).toHaveValue("Hi");
  });

  test("works with the keyboard alone", async ({ page }) => {
    await open(page);
    const line = page.getByRole("button", { name: "Mark text line by line" });
    await line.focus();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await expect(items(page, "highlight")).toHaveCount(1);
    await tool(page, "Arrow").press("Enter");
    await button(page, "Add to page").press("Enter");
    await expect(items(page, "arrow")).toBeFocused();
    const before = (await items(page, "arrow").boundingBox())!;
    await page.keyboard.press("Shift+ArrowRight");
    const after = (await items(page, "arrow").boundingBox())!;
    expect(after.x).toBeGreaterThan(before.x + 5);
    await button(page, "Move end").press("Shift+ArrowDown");
    expect((await items(page, "arrow").boundingBox())!.height).toBeGreaterThan(after.height + 5);
    expect(await types(await save(page))).toEqual(["Highlight", "Line"]);
  });

  test("a signature can be drawn and used again", async ({ page }) => {
    await open(page);
    await tool(page, "Signature").click();
    await press(page, 200, 200);
    await expect(button(page, "Use signature")).toBeDisabled();
    const pad = (await page.getByTestId("signature-pad").boundingBox())!;
    await page.mouse.move(pad.x + 40, pad.y + 60);
    await page.mouse.down();
    await page.mouse.move(pad.x + 160, pad.y + 30, { steps: 5 });
    await page.mouse.up();
    await button(page, "Use signature").click();
    await expect(items(page, "signature")).toHaveCount(1);
    await tool(page, "Signature").click();
    await press(page, 100, 300);
    await expect(items(page, "signature")).toHaveCount(2);
    expect(await types(await save(page))).toEqual(["Stamp", "Stamp"]);
  });

  test("the signature dialog ignores a late close event, and closes with Escape", async ({ page }) => {
    await open(page);
    await tool(page, "Signature").click();
    await button(page, "Create a signature").click();
    const dialog = page.getByRole("dialog", { name: "Create a signature" });
    await expect(dialog).toBeVisible();
    // In development, React closes and reopens the dialog, so the event arrives while it is open.
    await dialog.dispatchEvent("close");
    await page.getByRole("radio", { name: "Type", exact: true }).check();
    await expect(page.getByRole("textbox", { name: "Your name" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await button(page, "Create a signature").click();
    await expect(dialog).toBeVisible();
  });

  test("the saved page looks like the preview, also when rotated and cropped", async ({ page }) => {
    const doc = await PDFDocument.create();
    const source = doc.addPage([500, 700]);
    source.setCropBox(50, 100, 400, 500);
    source.setRotation(degrees(90));
    const file = { name: "report.pdf", mimeType: "application/pdf", buffer: Buffer.from(await doc.save()) };
    await page.goto("/annotate-pdf/");
    await page.locator('input[type="file"]').setInputFiles(file);
    await expect(sheet(page)).toBeVisible();
    await page.getByRole("group", { name: "Page 1" }).scrollIntoViewIfNeeded();
    await tool(page, "Text").click();
    await page.getByRole("radio", { name: "Black", exact: true }).check();
    await page.getByRole("radio", { name: "Large", exact: true }).check();
    await press(page, 150, 80);
    await page.getByRole("textbox", { name: "Text", exact: true }).fill("HHHHHHHH");
    await page.keyboard.press("Escape");
    const shown = await inkOf(page, true);
    const saved = Buffer.from(await save(page));
    await button(page, "Start over").click();
    await page.locator('input[type="file"]').setInputFiles({ ...file, buffer: saved });
    await expect(sheet(page)).toBeVisible();
    const drawn = await inkOf(page, false);
    drawn.forEach((edge, i) => expect(Math.abs(edge - shown[i])).toBeLessThan(0.02));
  });

  test("cancelling a save keeps the annotations", async ({ page }) => {
    await open(page);
    await drag(page, [95, 78], [120, 78]);
    // Hold back the annotate code and worker, so saving stays running until it is cancelled.
    await page.route("**/_next/static/**", () => {});
    await button(page, "Save PDF").click();
    await expect(page.getByRole("progressbar")).toBeVisible();
    await button(page, "Cancel").click();
    await expect(items(page, "highlight")).toHaveCount(1);
  });

  test("files that can't be used show clear errors", async ({ page }) => {
    await page.goto("/annotate-pdf/");
    const input = page.locator('input[type="file"]');
    await input.setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hello") });
    await expect(page.getByText("notes.txt is not a PDF. Choose a file that ends in .pdf.")).toBeVisible();
    await input.setInputFiles(corruptPdfFile("broken.pdf"));
    await expect(page.getByText("This file can't be read. It may be damaged. Choose a different file.")).toBeVisible();
    await button(page, "Choose a different file").click();
    await input.setInputFiles(pdfFile("report.pdf"));
    await expect(sheet(page)).toBeVisible();
    await tool(page, "Image").click();
    const image = page.getByTestId("annotate-image");
    await image.setInputFiles({ name: "a.gif", mimeType: "image/gif", buffer: Buffer.from("GIF89a") });
    await expect(page.getByText("a.gif is not a PNG or JPG image.")).toBeVisible();
    await image.setInputFiles({ name: "b.png", mimeType: "image/png", buffer: Buffer.from("not a picture") });
    await expect(page.getByText("b.png can't be opened.")).toBeVisible();
    await image.setInputFiles(PICTURE);
    await expect(page.getByText("b.png can't be opened.")).toBeHidden();
    await expect(items(page, "image")).toHaveCount(1);
  });

  test("the page is large at 100% on computers, and nothing scrolls sideways", async ({ page }) => {
    await open(page);
    // Window width, and how wide the page must be at least. A4 is 794 pixels wide on paper.
    for (const [width, least] of [[360, 280], [768, 480], [1024, 740], [1366, 880], [1920, 880]]) {
      await page.setViewportSize({ width, height: 900 });
      await expect.poll(async () => (await sheet(page).boundingBox())!.width).toBeGreaterThanOrEqual(least);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    }
  });

  test("the whole page can be shown at once, and annotated", async ({ page }) => {
    await open(page);
    const view = page.getByRole("group", { name: "Page 1" });
    const hidden = () => view.evaluate((e) => [e.scrollHeight - e.clientHeight, e.scrollWidth - e.clientWidth]);
    const fit = button(page, "Fit page");
    expect((await hidden())[0]).toBeGreaterThan(0);
    await fit.click();
    await expect(fit).toHaveAttribute("aria-pressed", "true");
    await expect.poll(hidden).toEqual([0, 0]);
    await drag(page, [95, 78], [120, 78]);
    await expect(items(page, "highlight")).toHaveCount(1);
    await fit.click();
    await expect(page.getByText("100%", { exact: true })).toBeVisible();
    await expect(fit).toHaveAttribute("aria-pressed", "false");
  });

  test("a custom colour can be picked", async ({ page }) => {
    await open(page);
    await expect(page.getByText("Custom colour")).toBeVisible();
    await page.getByLabel("Custom colour").fill("#12ab34");
    await drag(page, [95, 78], [120, 78]);
    await expect(items(page, "highlight").locator("rect").first()).toHaveAttribute("fill", "#12ab34");
  });

  test("every option fits the slim panel", async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    await open(page);
    const panel = (await page.getByRole("group", { name: "Tools" }).boundingBox())!;
    for (const name of ["Highlight", "Text", "Arrow", "Image", "Note", "Signature"]) {
      await tool(page, name).click();
      const edges = await button(page, "Save PDF").evaluate((save) =>
        [...save.parentElement!.parentElement!.querySelectorAll("button, select, label, input:not([type=file])")].map(
          (control) => control.getBoundingClientRect().right,
        ),
      );
      expect(Math.max(...edges), name).toBeLessThanOrEqual(panel.x + panel.width);
    }
  });

  test("fits a phone screen, with the tools in reach at the bottom", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await open(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    await expect(tool(page, "Highlight")).toBeInViewport();
    await expect(action(page, "Undo")).toBeInViewport();
    await tool(page, "Note").click();
    await press(page, 300, 78);
    const box = (await card(page).boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(360);
  });
});

/** The edges of the dark pixels on the page, as fractions of it: left, top, right, bottom. */
async function inkOf(page: Page, withText: boolean): Promise<number[]> {
  return sheet(page).evaluate(async (svg, drawText) => {
    const picture = new Image();
    picture.src = svg.querySelector("image")!.getAttribute("href")!;
    await picture.decode();
    const canvas = document.createElement("canvas");
    canvas.width = picture.naturalWidth;
    canvas.height = picture.naturalHeight;
    const context = canvas.getContext("2d")!;
    context.drawImage(picture, 0, 0);
    if (drawText) {
      // Draws the preview's text where the SVG shows it.
      const text = svg.querySelector("[data-kind=text] text")!;
      const scale = canvas.width / (svg as SVGSVGElement).viewBox.baseVal.width;
      const { fontFamily, fontWeight } = getComputedStyle(text);
      const at = (name: string) => Number(text.getAttribute(name)) * scale;
      context.font = `${fontWeight} ${at("font-size")}px ${fontFamily}`;
      context.fillText(text.textContent!, at("x"), at("y"));
    }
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
  }, withText);
}
