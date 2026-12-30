// SPDX-License-Identifier: AGPL-3.0-only
/**
 * The languages that OCR can read. Pure TypeScript.
 *
 * To add one: install its @tesseract.js-data package (the model is then copied into the site by
 * scripts/copy-pdfjs-assets.mjs) and add a line below.
 */

interface OcrLanguage {
  /** Tesseract's name for the model. */
  code: string;
  name: string;
  /** The language part of the browser's language tags, e.g. "en" in "en-GB". */
  tag: string;
  /** Download size of the model. */
  megabytes: number;
}

export const OCR_LANGUAGES = [
  { code: "eng", name: "English", tag: "en", megabytes: 3 },
  { code: "ben", name: "Bengali", tag: "bn", megabytes: 1.4 },
  { code: "hin", name: "Hindi", tag: "hi", megabytes: 1.4 },
  { code: "urd", name: "Urdu", tag: "ur", megabytes: 1 },
  { code: "ara", name: "Arabic", tag: "ar", megabytes: 1.7 },
  { code: "spa", name: "Spanish", tag: "es", megabytes: 2.1 },
  { code: "fra", name: "French", tag: "fr", megabytes: 0.7 },
  { code: "deu", name: "German", tag: "de", megabytes: 1.3 },
  { code: "por", name: "Portuguese", tag: "pt", megabytes: 1.4 },
  { code: "ita", name: "Italian", tag: "it", megabytes: 1.7 },
  { code: "rus", name: "Russian", tag: "ru", megabytes: 2.7 },
  { code: "chi_sim", name: "Chinese (Simplified)", tag: "zh", megabytes: 1.7 },
  { code: "jpn", name: "Japanese", tag: "ja", megabytes: 2 },
] as const satisfies readonly OcrLanguage[];

export type OcrLanguageCode = (typeof OCR_LANGUAGES)[number]["code"];

/** Download size of the engine itself, compressed. */
const ENGINE_MEGABYTES = 1.5;

/** The first of the browser's languages that OCR can read, otherwise English. */
export function defaultLanguage(browserLanguages: readonly string[]): OcrLanguageCode {
  for (const language of browserLanguages) {
    const tag = language.toLowerCase().split("-")[0];
    const match = OCR_LANGUAGES.find((l) => l.tag === tag);
    if (match) return match.code;
  }
  return "eng";
}

/** Adds or removes a language. The result is always in the order of OCR_LANGUAGES. */
export function toggleLanguage(chosen: readonly OcrLanguageCode[], code: OcrLanguageCode): OcrLanguageCode[] {
  return OCR_LANGUAGES.map((l) => l.code).filter((c) => (c === code ? !chosen.includes(c) : chosen.includes(c)));
}

/** What a visitor downloads to read these languages, in whole MB. */
export function downloadMegabytes(chosen: readonly OcrLanguageCode[]): number {
  const models = OCR_LANGUAGES.filter((l) => chosen.includes(l.code)).reduce((sum, l) => sum + l.megabytes, 0);
  return Math.ceil(models + ENGINE_MEGABYTES);
}
