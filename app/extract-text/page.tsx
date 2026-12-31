import type { Metadata } from "next";
import { ExtractTool } from "@/components/extract/extract-tool";
import { SELECT_PDF_STEP, privacyFaq, sizeLimitFaq } from "@/components/tool/tool-copy";
import { ToolPage } from "@/components/tool/tool-page";

export const metadata: Metadata = {
  title: "Extract text from a PDF privately in your browser",
  description:
    "Copy the text out of a PDF or save it as a plain text file, from every page or only the ones you choose. Free, no sign-up, and your file never leaves your device.",
};

const STEPS = [
  SELECT_PDF_STEP,
  {
    title: "Choose the pages",
    text: "Tap the pages you want or type ranges such as 1-3, 5. Choose nothing to get the text of every page.",
  },
  { title: "Copy or download", text: "Select Extract text, then copy the result or save it as a .txt file." },
] as const;

const FAQS = [
  privacyFaq("extracts the text", "so neither the file nor its text leaves your device"),
  {
    question: "Why does my PDF have no text?",
    answer:
      "Scanned PDFs are pictures of pages, so there is no text to take out. If you can't select the words in a PDF reader, this tool can't read them either. Our OCR PDF tool can: it recognises the words in the pictures, also on your device.",
  },
  {
    question: "Will the text keep its layout?",
    answer:
      "Each line of the PDF stays on its own line, with a blank line where there is a clear gap. Fonts, colours, images and table layouts are not kept, and text in columns may need tidying.",
  },
  {
    question: "What are page markers?",
    answer:
      'Turn on "Add page markers" to put a line such as "--- Page 3 ---" before each page\'s text, so you can tell where it came from.',
  },
  {
    question: "Can I extract text from protected PDFs?",
    answer:
      "Yes, in two steps. If the PDF needs a password or its settings don't allow copying, unlock it with our Remove password tool, which also works on your device. Then select the unlocked copy here. Only do this if you have the right to copy from the file.",
  },
  sizeLimitFaq(),
] as const;

export default function ExtractTextPage() {
  return (
    <ToolPage
      title="Extract text from a PDF"
      promise="Copy or save the words in your PDF. Your file never leaves your browser."
      steps={STEPS}
      faqs={FAQS}
      related={["ocr-pdf", "pdf-to-images", "split-pdf"]}
      howToHeading="How to extract text from a PDF"
      faqHeading="Frequently asked questions about extracting text"
    >
      <ExtractTool />
    </ToolPage>
  );
}
