import type { Metadata } from "next";
import { OcrTool } from "@/components/ocr/ocr-tool";
import { SELECT_PDF_STEP, privacyFaq, sizeLimitFaq } from "@/components/tool/tool-copy";
import { ToolPage } from "@/components/tool/tool-page";
import { OCR_LANGUAGES } from "@/lib/ocr/languages";

export const metadata: Metadata = {
  title: "OCR a PDF privately in your browser",
  description:
    "Turn a scanned PDF into one you can search and copy from, or save its text. Reads 13 languages. Free, no sign-up, and your file never leaves your device.",
};

const STEPS = [
  SELECT_PDF_STEP,
  {
    title: "Choose languages and pages",
    text: "Tick the languages in the document. Pick pages if you don't want all of them, then select Recognise text.",
  },
  {
    title: "Download the PDF or its text",
    text: "Save the searchable PDF, or open the Text tab to copy the words or save them as a .txt file.",
  },
] as const;

const FAQS = [
  privacyFaq(
    "recognises the text",
    "neither the file nor its text. The first time you use the tool, your browser downloads the text reader and the languages you choose from this site. After that, nothing more is needed to read your file",
  ),
  {
    question: "What does a searchable PDF look like?",
    answer:
      "The same as before. The recognised words are added as an invisible layer on top of each page, so you can search, select and copy them in your PDF reader. The scan itself is not changed.",
  },
  {
    question: "Which languages can it read?",
    answer: `${OCR_LANGUAGES.slice(0, -1).map(({ name }) => name).join(", ")} and ${OCR_LANGUAGES.at(-1)?.name}. You can choose several for a document that mixes languages. Choose only the ones you need, because each one can make reading slower. Text that runs from top to bottom can't be read.`,
  },
  {
    question: "How accurate is it?",
    answer:
      "Sharp, straight scans of printed text work best. Blurry, faint or low-resolution scans, unusual fonts and tables lead to mistakes, so check names and numbers before you rely on them. Pages that were hard to read are listed with the result.",
  },
  {
    question: "Can it read handwriting?",
    answer: "Usually not. It is made for printed text.",
  },
  {
    question: "What if my pages are sideways or upside down?",
    answer:
      "Turn them first with our Rotate PDF tool, which also works on your device, then select the new file here. Slightly crooked scans are fine: they are straightened while reading, and your pages stay as they are.",
  },
  {
    question: "Why were some pages skipped?",
    answer:
      "They already have text, so they are already searchable. If that text is wrong, turn on “Read pages that already have text too”. The old text stays in the file, so words on those pages may show up twice when you search.",
  },
  {
    question: "What happens to the rest of my PDF?",
    answer:
      "Bookmarks, links, form fields and pages you didn't choose are kept. An existing digital signature may no longer be valid, because any change to a signed PDF can break it.",
  },
  sizeLimitFaq("Long scans can take several minutes, and they"),
  {
    question: "Can I use a password-protected PDF?",
    answer:
      "Yes, in two steps. Unlock the file with our Remove password tool, which also works on your device, then select the unlocked copy here. Only do this if you have the right to copy from the file.",
  },
] as const;

export default function OcrPdfPage() {
  return (
    <ToolPage
      title="Make a scanned PDF searchable"
      promise="Recognise the text in scans so you can search and copy it. Your file never leaves your browser."
      steps={STEPS}
      faqs={FAQS}
      related={["extract-text", "rotate-pdf", "remove-pdf-password"]}
      howToHeading="How to make a scanned PDF searchable"
      faqHeading="Frequently asked questions about OCR"
    >
      <OcrTool />
    </ToolPage>
  );
}
