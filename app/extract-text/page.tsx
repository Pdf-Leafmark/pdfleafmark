import type { Metadata } from "next";
import { ExtractTool } from "@/components/extract/extract-tool";
import { ToolPage } from "@/components/tool/tool-page";

export const metadata: Metadata = {
  title: "Extract text from a PDF privately in your browser",
  description:
    "Copy the text out of a PDF or save it as a plain text file, from every page or only the ones you choose. Free, no sign-up, and your file never leaves your device.",
};

const STEPS = [
  { title: "Select your PDF", text: "Choose a PDF file, or drop it onto the box above. You'll see a preview of every page." },
  {
    title: "Choose the pages",
    text: "Tap the pages you want or type ranges such as 1-3, 5. Choose nothing to get the text of every page.",
  },
  { title: "Copy or download", text: "Select Extract text, then copy the result or save it as a .txt file." },
] as const;

const FAQS = [
  {
    question: "Is my PDF sent to a server?",
    answer:
      "No. Your browser reads the file from your device and extracts the text inside this tab. Nothing is sent to us or anyone else, so neither the file nor its text leaves your device.",
  },
  {
    question: "Why does my PDF have no text?",
    answer:
      "Scanned PDFs are pictures of pages, so there is no text to take out. If you can't select the words in a PDF reader, this tool can't read them either.",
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
      "Not if the PDF needs a password or its settings don't allow copying. Remove the password in a PDF reader first, or ask the person who made the file for a version you can copy from.",
  },
  {
    question: "Is there a size limit?",
    answer:
      "Everything happens in your browser's memory, so a file can be up to 300 MB. Very large files can be slow on phones and older computers.",
  },
] as const;

export default function ExtractTextPage() {
  return (
    <ToolPage
      title="Extract text from a PDF"
      promise="Copy or save the words in your PDF. Your file never leaves your browser."
      steps={STEPS}
      faqs={FAQS}
      related={["split-pdf", "organize-pdf", "merge-pdf"]}
      howToHeading="How to extract text from a PDF"
      faqHeading="Frequently asked questions about extracting text"
    >
      <ExtractTool />
    </ToolPage>
  );
}
