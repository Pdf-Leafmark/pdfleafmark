import type { Metadata } from "next";
import { CompressTool } from "@/components/compress/compress-tool";
import { privacyFaq } from "@/components/tool/tool-copy";
import { ToolPage } from "@/components/tool/tool-page";

export const metadata: Metadata = {
  title: "Compress PDF files, privately",
  description:
    "Make PDF files smaller in your browser, or down to a size you choose. Free, no sign-up, and your files never leave your device.",
};

const STEPS = [
  { title: "Select your PDFs", text: "Choose one or more PDF files, or drop them onto the box above." },
  {
    title: "Choose how small",
    text: "Pick a level, set your own image quality, or enter the largest size a file may be.",
  },
  { title: "Download", text: "See how much smaller each file is, then save it. If it isn't right, try other settings." },
] as const;

const FAQS = [
  privacyFaq("compresses it"),
  {
    question: "How much smaller will my PDF get?",
    answer:
      "It depends on what is inside. Scans and photos often shrink a lot, because images take the most space. A PDF with mostly text is usually small already, and the tool tells you when it can't make a file smaller.",
  },
  {
    question: "Will the quality get worse?",
    answer:
      "Text stays sharp and can still be selected and searched, unless the page is a scan, which is an image. Images lose some detail at every level except Light. Your original file isn't changed, so you can try another level if you don't like the result.",
  },
  {
    question: "Can I compress a PDF to a certain size?",
    answer:
      "Yes. Choose Target size and enter a limit in MB. The tool keeps the best quality that fits. If a file can't get that small, you get the smallest version it can make.",
  },
  {
    question: "What stays the same?",
    answer:
      "Pages, links, bookmarks and form fields are kept, and your original file isn't changed. Fonts and some special images, such as those made for printing presses, are left as they are. A digital signature will no longer be valid, because any change to a signed PDF breaks it.",
  },
  {
    question: "Is there a size limit?",
    answer:
      "Everything happens in your browser's memory, so the files can be up to 300 MB together. Files with many large images can be slow on phones and older computers.",
  },
] as const;

export default function CompressPdfPage() {
  return (
    <ToolPage
      title="Compress PDF files"
      promise="Make PDFs smaller to email or share. Your files never leave your browser."
      steps={STEPS}
      faqs={FAQS}
      related={["merge-pdf", "split-pdf", "organize-pdf"]}
      howToHeading="How to compress a PDF"
      faqHeading="Frequently asked questions about compressing PDFs"
    >
      <CompressTool />
    </ToolPage>
  );
}
