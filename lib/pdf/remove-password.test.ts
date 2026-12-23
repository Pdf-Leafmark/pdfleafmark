import { PDFDocument } from "pdf-lib";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Qpdf } from "./qpdf";
import { RemovePasswordError, removePassword, type RemovePasswordFailure } from "./remove-password";
import {
  ENCRYPTIONS,
  certificatePdf,
  corruptPdf,
  makeNumberedPdf,
  notAPdf,
  pageWidths,
  protectPdf,
  testQpdf,
} from "./test-fixtures";

const encryptions = Object.keys(ENCRYPTIONS) as (keyof typeof ENCRYPTIONS)[];

async function failure(input: Uint8Array, password: string): Promise<RemovePasswordFailure> {
  const qpdf = await testQpdf();
  try {
    removePassword(qpdf, input, password);
  } catch (error) {
    if (error instanceof RemovePasswordError) return error.reason;
    throw error;
  }
  throw new Error("expected a failure");
}

afterEach(() => vi.restoreAllMocks());

describe("removePassword", () => {
  describe.each(encryptions)("%s", (encryption) => {
    it("saves the same pages without the password", async () => {
      const locked = await protectPdf(await makeNumberedPdf(301, 3), { password: "leaf", encryption });
      expect((await PDFDocument.load(locked, { ignoreEncryption: true })).isEncrypted).toBe(true);

      const { bytes, pageCount } = removePassword(await testQpdf(), locked, "leaf");
      expect(pageCount).toBe(3);
      // Loads without ignoreEncryption, so this also proves that it is not encrypted any more.
      expect(await pageWidths(bytes)).toEqual([301, 302, 303]);
    });

    it("refuses a wrong or empty password", async () => {
      const locked = await protectPdf(await makeNumberedPdf(301, 1), { password: "leaf", encryption });
      expect(await failure(locked, "Leaf")).toBe("wrong-password");
      expect(await failure(locked, "")).toBe("wrong-password");
    });

    it("accepts accented letters and the owner password", async () => {
      const locked = await protectPdf(await makeNumberedPdf(301, 1), { password: "pässé 1", encryption });
      const qpdf = await testQpdf();
      expect(removePassword(qpdf, locked, "pässé 1").pageCount).toBe(1);
      expect(removePassword(qpdf, locked, "owner").pageCount).toBe(1);
      expect(await failure(locked, "passe 1")).toBe("wrong-password");
    });

    it("removes restrictions from a file that opens without a password", async () => {
      const restricted = await protectPdf(await makeNumberedPdf(301, 2), { password: "", encryption });
      expect(await pageWidths(removePassword(await testQpdf(), restricted, "").bytes)).toEqual([301, 302]);
    });
  });

  it("accepts a non-Latin password, and one that looks like an option", async () => {
    const qpdf = await testQpdf();
    for (const password of ["পাসওয়ার্ড", "日本語", "--help", "@file", " spaced "]) {
      const locked = await protectPdf(await makeNumberedPdf(301, 1), { password: `x${password}` });
      expect(removePassword(qpdf, locked, `x${password}`).pageCount).toBe(1);
    }
  });

  it("keeps form values and the title", async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([300, 300]);
    doc.setTitle("Tax form");
    const field = doc.getForm().createTextField("name");
    field.setText("Ada");
    field.addToPage(page);
    const locked = await protectPdf(await doc.save(), { password: "leaf" });

    const unlocked = await PDFDocument.load(removePassword(await testQpdf(), locked, "leaf").bytes);
    expect(unlocked.getForm().getTextField("name").getText()).toBe("Ada");
    expect(unlocked.getTitle()).toBe("Tax form");
  });

  it("copies a file that has no protection", async () => {
    const plain = await makeNumberedPdf(301, 2);
    expect(await pageWidths(removePassword(await testQpdf(), plain, "").bytes)).toEqual([301, 302]);
  });

  it("explains files it cannot unlock", async () => {
    expect(await failure(await certificatePdf(), "leaf")).toBe("encrypted");
    expect(await failure(corruptPdf(), "leaf")).toBe("invalid");
    expect(await failure(notAPdf(), "leaf")).toBe("invalid");
    expect(await failure(new Uint8Array(), "leaf")).toBe("invalid");
  });

  it("reports progress up to 100%", async () => {
    const locked = await protectPdf(await makeNumberedPdf(301, 40), { password: "leaf" });
    const steps: [number, number][] = [];
    removePassword(await testQpdf(), locked, "leaf", { onProgress: (...step) => steps.push(step) });
    expect(steps.at(-1)).toEqual([100, 100]);
    expect(steps.every(([done, total], i) => total === 100 && done >= (steps[i - 1]?.[0] ?? 0))).toBe(true);
  });

  it("prints nothing to the console and leaves no files behind", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const locked = await protectPdf(await makeNumberedPdf(301, 1), { password: "leaf" });
    const { files } = await testQpdf();

    removePassword(await testQpdf(), locked, "leaf");
    await failure(locked, "wrong");
    expect(log).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
    for (const path of ["/input.pdf", "/output.pdf", "/password"]) expect(() => files.readFile(path)).toThrow();
  });

  describe("with a stand-in qpdf", () => {
    const standIn = (run: Qpdf["run"]): Qpdf => ({
      files: { writeFile: () => {}, readFile: () => new Uint8Array(1), unlink: () => {} },
      run,
    });

    it("reports running out of memory", () => {
      const qpdf = standIn(() => ({ code: 2, lines: ["std::bad_alloc"] }));
      expect(() => removePassword(qpdf, new Uint8Array(), "")).toThrow("memory");
    });

    it("accepts warnings, but not a result without pages", () => {
      const pages = (count: string) =>
        standIn(([command]) => ({ code: 3, lines: command === "--show-npages" ? ["WARNING: repaired", count] : [] }));
      expect(removePassword(pages("7"), new Uint8Array(), "").pageCount).toBe(7);
      expect(() => removePassword(pages("0"), new Uint8Array(), "")).toThrow("invalid");
    });
  });
});
