import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { certificatePdf, protectPdf } from "../lib/pdf/test-fixtures";
import { corruptPdfFile, makePdf, pageLabels, pdfFile, watchConsole } from "./fixtures";
import { guardNetwork } from "./network-guard";

const PASSWORD = "Leaf-pässword 7";
const PATH = "/remove-pdf-password/";

const asFile = (name: string, bytes: Uint8Array) => ({
  name,
  mimeType: "application/pdf",
  buffer: Buffer.from(bytes),
});

/** Needs PASSWORD to open. Its pages are labelled "S p1", "S p2", ... */
const lockedPdf = async (name = "statement.pdf", pages = 2) =>
  asFile(name, await protectPdf(makePdf("S", pages), { password: PASSWORD }));

/** Opens without a password, but is encrypted with restrictions. */
const restrictedPdf = async (name = "handout.pdf") =>
  asFile(name, await protectPdf(makePdf("R", 2), { password: "" }));

type Upload = { name: string; mimeType: string; buffer: Buffer };

async function open(page: Page, file: Upload, path = PATH) {
  await page.goto(path);
  await page.locator('input[type="file"]').first().setInputFiles(file);
}

const passwordBox = (page: Page) => page.getByLabel("Password", { exact: true });
const removeButton = (page: Page) => page.getByRole("button", { name: "Remove password", exact: true });

async function unlock(page: Page) {
  await passwordBox(page).fill(PASSWORD);
  await removeButton(page).click();
  await expect(page.getByText("The password is removed")).toBeVisible();
}

async function download(page: Page, name: string) {
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("link", { name: `Download ${name}` }).click();
  const file = await downloadPromise;
  expect(file.suggestedFilename()).toBe(name);
  return new Uint8Array(await readFile((await file.path())!));
}

test.describe("remove password", () => {
  test("unlocks a file on the device, after a wrong password", async ({ page, baseURL }) => {
    const errors = await watchConsole(page);
    const guard = guardNetwork(page, new URL(baseURL!).origin);
    await open(page, await lockedPdf());
    await expect(page.getByText("This PDF needs a password to open")).toBeVisible();
    await expect(removeButton(page)).toBeDisabled();

    // Keyboard only: type, Enter, and after the error type again without clicking.
    await expect(passwordBox(page)).not.toBeFocused();
    await passwordBox(page).focus();
    await page.keyboard.type("wrong");
    await page.keyboard.press("Enter");
    await expect(page.getByText("That password didn't open the file.")).toBeVisible();
    await expect(passwordBox(page)).toBeFocused();
    await expect(passwordBox(page)).toHaveAttribute("aria-invalid", "true");
    await passwordBox(page).fill(PASSWORD);
    await expect(page.getByText("That password didn't open the file.")).toBeHidden();
    await page.keyboard.press("Enter");

    await expect(page.getByText("The password is removed")).toBeVisible();
    // pageLabels loads the file without a password, which fails if it is still encrypted.
    expect(await pageLabels(await download(page, "statement-unlocked.pdf"))).toEqual(["S p1", "S p2"]);

    expect(guard.requests.some((r) => r.url.endsWith("/qpdf.wasm"))).toBe(true);
    expect(guard.leaks([PASSWORD, "wrong", "statement"])).toEqual([]);
    expect(errors).toEqual([]);
    // Nothing is kept once the tab closes, and nothing is written while it is open.
    expect(await page.evaluate(() => [localStorage.length, sessionStorage.length, document.cookie])).toEqual([0, 0, ""]);
    expect(page.url()).toBe(`${baseURL}${PATH}`);
  });

  test("forgets the password after it has worked", async ({ page }) => {
    await open(page, await lockedPdf());
    await unlock(page);
    await page.getByRole("button", { name: "Start over" }).click();
    await page.locator('input[type="file"]').setInputFiles(await lockedPdf("again.pdf"));
    await expect(passwordBox(page)).toHaveValue("");
  });

  test("shows and hides the password", async ({ page }) => {
    await open(page, await lockedPdf());
    await expect(passwordBox(page)).toHaveAttribute("type", "password");
    await page.getByRole("button", { name: "Show password" }).click();
    await expect(passwordBox(page)).toHaveAttribute("type", "text");
    await page.getByRole("button", { name: "Hide password" }).click();
    await expect(passwordBox(page)).toHaveAttribute("type", "password");
  });

  test("removes restrictions after a notice, without a password", async ({ page }) => {
    await open(page, await restrictedPdf());
    await expect(page.getByText("Continue only if you have the right to change this file.")).toBeVisible();
    await expect(passwordBox(page)).toHaveCount(0);
    await page.getByRole("button", { name: "Remove restrictions" }).click();
    await expect(page.getByText("The restrictions are removed")).toBeVisible();
    expect(await pageLabels(await download(page, "handout-unlocked.pdf"))).toEqual(["R p1", "R p2"]);
  });

  test("explains files it has nothing to do for or cannot open", async ({ page }) => {
    await open(page, pdfFile("plain.pdf"));
    await expect(page.getByText("This PDF has no password")).toBeVisible();

    const other = page.getByRole("button", { name: "Choose a different file" });
    await other.click();
    await page.locator('input[type="file"]').setInputFiles(corruptPdfFile("broken.pdf"));
    await expect(page.getByText("This file can't be read. It may be damaged.")).toBeVisible();

    await other.click();
    await page.locator('input[type="file"]').setInputFiles(asFile("contract.pdf", await certificatePdf()));
    await expect(page.getByText("protected with a certificate, not a password")).toBeVisible();

    await other.click();
    await page.locator('input[type="file"]').setInputFiles({
      name: "notes.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("hello"),
    });
    await expect(page.getByText("notes.txt is not a PDF.")).toBeVisible();
  });

  test("can be cancelled and tried again", async ({ page }) => {
    await open(page, await lockedPdf());
    await passwordBox(page).fill(PASSWORD);
    // Hold back qpdf, so the run stays active until it is cancelled.
    await page.route("**/qpdf.wasm", () => {});
    await removeButton(page).click();
    await expect(page.getByRole("progressbar", { name: "Removing the password" })).toBeVisible();
    await page.getByRole("button", { name: "Cancel" }).click();
    await page.unroute("**/qpdf.wasm");
    await unlock(page);
  });

  test("says so when qpdf cannot be loaded", async ({ page }) => {
    await open(page, await lockedPdf());
    await page.route("**/qpdf.wasm", (route) => route.abort());
    await passwordBox(page).fill(PASSWORD);
    await removeButton(page).click();
    await expect(page.getByRole("alert").filter({ hasText: "The tool could not load." })).toBeVisible();
  });

  test("on a phone, the button is as wide as the password box", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, await lockedPdf());
    const box = (await passwordBox(page).boundingBox())!;
    const button = (await removeButton(page).boundingBox())!;
    expect(button.width).toBeCloseTo(box.width, 0);
    expect(button.x).toBeCloseTo(box.x, 0);
    expect(button.y).toBeGreaterThanOrEqual(box.y + box.height);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });
});

test.describe("protected files in the other tools", () => {
  const link = (page: Page, name: RegExp) => page.getByRole("link", { name });

  test("compress: marks protected files and waits until they are removed", async ({ page }) => {
    await page.goto("/compress-pdf/");
    await page.locator('input[type="file"]').setInputFiles([await lockedPdf(), await restrictedPdf(), pdfFile("a.pdf")]);
    await expect(page.getByText("2 files can't be compressed. Remove them to continue.")).toBeVisible();
    await expect(link(page, /^Remove password/)).toHaveAttribute("href", PATH);
    await expect(link(page, /^Remove restrictions/)).toHaveAttribute("href", PATH);
    const compress = page.getByRole("button", { name: /^Compress PDF/ });
    await expect(compress).toBeDisabled();
    await page.getByRole("button", { name: "Remove statement.pdf" }).click();
    await page.getByRole("button", { name: "Remove handout.pdf" }).click();
    await expect(compress).toBeEnabled();
  });

  for (const path of ["/split-pdf/", "/organize-pdf/", "/rotate-pdf/", "/watermark-pdf/", "/annotate-pdf/", "/extract-text/"]) {
    test(`${path} links to the remove password tool`, async ({ page }) => {
      await open(page, await lockedPdf(), path);
      await expect(page.getByRole("alert").filter({ hasText: "This PDF is password protected." })).toBeVisible();
      const remove = link(page, /^Remove the password here/);
      await expect(remove).toHaveAttribute("href", PATH);
      await expect(remove).toHaveAttribute("target", "_blank");
    });
  }

  for (const path of ["/split-pdf/", "/organize-pdf/", "/rotate-pdf/", "/watermark-pdf/", "/annotate-pdf/"]) {
    test(`${path} says when a file has restrictions`, async ({ page }) => {
      await open(page, await restrictedPdf(), path);
      await expect(page.getByText("This PDF has restrictions that stop it")).toBeVisible();
      await expect(link(page, /^Remove them here/)).toHaveAttribute("href", PATH);
    });
  }

  test("split: unlock in the new tab, then use the unlocked file", async ({ page, context, baseURL }) => {
    const { origin } = new URL(baseURL!);
    const guards = [guardNetwork(page, origin)];
    context.on("page", (opened) => guards.push(guardNetwork(opened, origin)));
    await open(page, await lockedPdf(), "/split-pdf/");
    const tab = context.waitForEvent("page");
    await link(page, /^Remove the password here/).click();
    const unlocker = await tab;
    // The file came along: nothing to choose again.
    await expect(unlocker.getByText("statement.pdf", { exact: true })).toBeVisible();
    await expect(passwordBox(unlocker)).toBeVisible();
    await unlock(unlocker);
    const unlocked = asFile("statement-unlocked.pdf", await download(unlocker, "statement-unlocked.pdf"));

    // Handing the file over left nothing in a request, a URL or the browser's storage.
    expect(guards).toHaveLength(2);
    for (const guard of guards) expect(guard.leaks([PASSWORD, "statement"])).toEqual([]);
    expect(unlocker.url()).toBe(`${origin}${PATH}`);
    expect(
      await unlocker.evaluate(async () => [
        localStorage.length,
        sessionStorage.length,
        (await indexedDB.databases()).length,
        (await caches.keys()).length,
      ]),
    ).toEqual([0, 0, 0, 0]);

    await page.getByRole("button", { name: "Choose a different file" }).click();
    await page.locator('input[type="file"]').setInputFiles(unlocked);
    await page.getByRole("radio", { name: /^Every page/ }).check();
    await page.getByRole("button", { name: "Split PDF" }).click();
    await expect(page.getByText("Your 2 PDFs are ready")).toBeVisible();
  });

  for (const [device, width] of [["computer", 1280], ["phone", 390], ["small phone", 360]] as const) {
    test(`on a ${device}, the page below the tool stays still from landing to download`, async ({ browser, baseURL }) => {
      // Sized through the context, so the new tab gets the same size.
      const size = { baseURL, viewport: { width, height: 844 } };
      const context = await browser.newContext(size);
      const page = await context.newPage();
      await open(page, await lockedPdf(), "/split-pdf/");
      const tab = context.waitForEvent("page");
      await link(page, /^Remove the password here/).click();
      const unlocker = await tab;
      const heading = unlocker.locator("#how-to-heading");
      const top = () => heading.evaluate((el) => Math.round(el.getBoundingClientRect().top + window.scrollY));

      // The prerendered page, as it looks before any script has run.
      const plain = await browser.newContext({ ...size, javaScriptEnabled: false });
      const still = await plain.newPage();
      await still.goto(unlocker.url());
      const landed = Math.round((await still.locator("#how-to-heading").boundingBox())!.y);
      await plain.close();

      await expect(passwordBox(unlocker)).toBeVisible();
      expect(await top()).toBe(landed);
      await passwordBox(unlocker).fill("wrong");
      await removeButton(unlocker).click();
      await expect(unlocker.getByText("That password didn't open the file.")).toBeVisible();
      expect(await top()).toBe(landed);
      await unlock(unlocker);
      expect(await top()).toBe(landed);
      await context.close();
    });
  }

  test("after a reload without a file to hand over, the drop zone comes back", async ({ page, context }) => {
    await open(page, await lockedPdf(), "/split-pdf/");
    const tab = context.waitForEvent("page");
    await link(page, /^Remove the password here/).click();
    const unlocker = await tab;
    await expect(passwordBox(unlocker)).toBeVisible();
    await unlocker.reload();
    await expect(unlocker.getByRole("button", { name: "Select a PDF file" })).toBeVisible();
  });

  test("a file with restrictions is handed over too", async ({ page, context }) => {
    await open(page, await restrictedPdf(), "/rotate-pdf/");
    const tab = context.waitForEvent("page");
    await link(page, /^Remove them here/).click();
    const unlocker = await tab;
    await unlocker.getByRole("button", { name: "Remove restrictions" }).click();
    await expect(unlocker.getByText("The restrictions are removed")).toBeVisible();
  });

  test("the remove password tool ignores files from anywhere but the tab that opened it", async ({ page }) => {
    await page.goto(PATH);
    await page.evaluate(() => {
      const file = new File(["%PDF-1.7"], "planted.pdf", { type: "application/pdf" });
      window.postMessage({ type: "pdfleafmark:file", file }, window.location.origin);
    });
    await expect(page.getByRole("button", { name: "Select a PDF file" })).toBeVisible();
    await expect(page.getByText("planted.pdf")).toHaveCount(0);
  });

  test("merge: marks protected files, keeps the list, and merges the unlocked copy", async ({ page, context }) => {
    await page.goto("/merge-pdf/");
    const input = page.locator('input[type="file"]');
    await input.setInputFiles([pdfFile("a.pdf"), await lockedPdf(), await restrictedPdf()]);
    const merge = page.getByRole("button", { name: "Merge PDFs" });
    await expect(page.getByText("2 files are protected.")).toBeVisible();
    await expect(link(page, /^Remove restrictions/)).toHaveAttribute("href", PATH);
    await expect(merge).toBeDisabled();

    const tab = context.waitForEvent("page");
    await link(page, /^Remove password/).click();
    const unlocker = await tab;
    // The file came along: nothing to choose again.
    await expect(unlocker.getByText("statement.pdf", { exact: true })).toBeVisible();
    await expect(passwordBox(unlocker)).toBeVisible();
    await unlock(unlocker);
    const unlocked = asFile("unlocked.pdf", await download(unlocker, "statement-unlocked.pdf"));

    await page.getByRole("button", { name: "Remove statement.pdf" }).click();
    await page.getByRole("button", { name: "Remove handout.pdf" }).click();
    await input.setInputFiles(unlocked);
    await merge.click();
    await expect(page.getByText("Your merged PDF is ready")).toBeVisible();
    expect(await pageLabels(await download(page, "merged.pdf"))).toEqual(["A", "S p1", "S p2"]);
  });
});
