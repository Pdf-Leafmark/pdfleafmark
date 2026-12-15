import type { Metadata } from "next";
import { SplitTool } from "@/components/split/split-tool";
import { ToolPage } from "@/components/tool/tool-page";

export const metadata: Metadata = {
  title: "Split PDF and extract pages privately in your browser",
  description:
    "Pull pages out of a PDF or split it into separate files, page by page or by range. Free, no sign-up, and your file never leaves your device.",
};

const STEPS = [
  { title: "Select your PDF", text: "Choose a PDF file, or drop it onto the box above. You'll see a preview of every page." },
  {
    title: "Choose the pages",
    text: "Tap the pages you want or type ranges such as 1-3, 5. Or save every page as its own file.",
  },
  { title: "Split and download", text: "Select Split PDF, then save the new files one by one or all together as a ZIP." },
] as const;

const FAQS = [
  {
    question: "Is my PDF sent to a server?",
    answer:
      "No. Your browser reads the file from your device and splits it inside this tab. Nothing is sent to us or anyone else, so the tool keeps working even if you go offline after the page loads.",
  },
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
  {
    question: "Is there a size limit?",
    answer:
      "Everything happens in your browser's memory, so a file can be up to 300 MB. Very large files, or splitting a long document into single pages, can be slow on phones and older computers.",
  },
  {
    question: "Can I split password-protected PDFs?",
    answer:
      "Not yet. To split a protected file, remove its password in a PDF reader first, then select it here.",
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
