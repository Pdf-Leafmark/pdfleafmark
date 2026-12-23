import type { Metadata } from "next";
import { SplitTool } from "@/components/split/split-tool";
import { SELECT_PDF_STEP, privacyFaq, sizeLimitFaq } from "@/components/tool/tool-copy";
import { ToolPage } from "@/components/tool/tool-page";

export const metadata: Metadata = {
  title: "Split PDF and extract pages privately in your browser",
  description:
    "Pull pages out of a PDF or split it into separate files, page by page or by range. Free, no sign-up, and your file never leaves your device.",
};

const STEPS = [
  SELECT_PDF_STEP,
  {
    title: "Choose the pages",
    text: "Tap the pages you want or type ranges such as 1-3, 5. Or save every page as its own file.",
  },
  { title: "Split and download", text: "Select Split PDF, then save the new files one by one or all together as a ZIP." },
] as const;

const FAQS = [
  privacyFaq("splits it"),
  {
    question: "How do I extract only some pages?",
    answer:
      'Choose "Choose pages", then tap the pages you want or type them, for example 1-3, 5, 8-. "8-" means page 8 to the last page. Pick "One PDF" to get all of them in one file, or "One PDF per range" to get a file for each range.',
  },
  {
    question: "How do I download many files at once?",
    answer:
      "When the split creates more than one file, you can download them all together as a ZIP, or each file on its own.",
  },
  sizeLimitFaq("Very large files, or splitting a long document into single pages,"),
  {
    question: "Can I split password-protected PDFs?",
    answer:
      "Yes, in two steps. Unlock the file with our Remove password tool, which also works on your device, then select the unlocked copy here.",
  },
  {
    question: "Will the new PDFs keep the original quality?",
    answer: "Yes. Pages are copied as they are, without re-compressing text or images.",
  },
] as const;

export default function SplitPdfPage() {
  return (
    <ToolPage
      title="Split PDF files"
      promise="Extract pages or split a PDF into separate files. Your file never leaves your browser."
      steps={STEPS}
      faqs={FAQS}
      related={["merge-pdf", "organize-pdf", "compress-pdf"]}
      howToHeading="How to split a PDF"
      faqHeading="Frequently asked questions about splitting PDFs"
    >
      <SplitTool />
    </ToolPage>
  );
}
