import { describe, expect, it } from "vitest";
import packageJson from "@/package.json";
import { OCR_LANGUAGES, defaultLanguage, downloadMegabytes, toggleLanguage } from "./languages";

describe("OCR_LANGUAGES", () => {
  it("has a pinned model package for each language, and no package without a language", () => {
    const models = Object.keys(packageJson.dependencies).filter((name) => name.startsWith("@tesseract.js-data/"));
    expect(OCR_LANGUAGES.map(({ code }) => `@tesseract.js-data/${code}`).sort()).toEqual(models.sort());
  });
});

describe("defaultLanguage", () => {
  it.each([
    [["bn-BD", "en"], "ben"],
    [["nl", "DE-at"], "deu"],
    [["zh-Hans-CN"], "chi_sim"],
    [["nl"], "eng"],
    [[], "eng"],
  ])("%j -> %s", (languages, code) => {
    expect(defaultLanguage(languages)).toBe(code);
  });
});

describe("toggleLanguage", () => {
  it("adds in list order and removes", () => {
    expect(toggleLanguage(["ben"], "eng")).toEqual(["eng", "ben"]);
    expect(toggleLanguage(["eng", "ben"], "eng")).toEqual(["ben"]);
    expect(toggleLanguage(["eng"], "eng")).toEqual([]);
  });
});

describe("downloadMegabytes", () => {
  it("includes the engine and rounds up", () => {
    expect(downloadMegabytes(["eng"])).toBe(5);
    expect(downloadMegabytes(["eng", "ben"])).toBe(6);
  });
});
