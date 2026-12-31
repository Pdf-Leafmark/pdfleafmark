import type { Metadata } from "next";
import { ImagesTool } from "@/components/pdf-to-images/images-tool";
import { SELECT_PDF_STEP, privacyFaq, sizeLimitFaq } from "@/components/tool/tool-copy";
import { ToolPage } from "@/components/tool/tool-page";

export const metadata: Metadata = {
  title: "Convert PDF to PNG or JPG images, privately",
  description:
    "Save PDF pages as PNG or JPG images, one per page or joined into a long image. Choose the resolution. Free, no sign-up, and your file never leaves your device.",
};

const STEPS = [
  SELECT_PDF_STEP,
  {
    title: "Choose pages and format",
    text: "Pick PNG or JPG and a resolution. Tap the pages you want, or choose nothing to convert every page.",
  },
  { title: "Convert and download", text: "Select Convert, then download each image or all of them as one ZIP file." },
] as const;

const FAQS = [
  privacyFaq("draws the pages as images"),
  {
    question: "Should I choose PNG or JPG?",
    answer:
      "PNG keeps text and drawings perfectly sharp. JPG makes much smaller files for photos and scanned pages, with a small loss of detail. If you are not sure, start with PNG.",
  },
  {
    question: "Which resolution do I need?",
    answer:
      "Screen (96 DPI) is enough for chats and websites. Standard (150 DPI) is clear on every screen. Print (300 DPI) stays sharp on paper. With Custom you can type a DPI, or the exact width in pixels.",
  },
  {
    question: "What is a long image?",
    answer:
      "It joins the pages below each other in one picture, which is handy for chats and posts. Browsers limit how large a picture can be, so the tool tells you how many pages fit.",
  },
  {
    question: "Why are my images smaller than I asked for?",
    answer:
      "Phones and browsers can't make pictures above a certain size. Pages that are too large get the highest resolution that fits, and the tool says so before you convert. A computer allows larger images than a phone.",
  },
  {
    question: "Can I get the photos inside a PDF?",
    answer: "Not yet. This tool makes a picture of each whole page. It doesn't take out the separate photos on it.",
  },
  sizeLimitFaq("Long documents at a high resolution"),
  {
    question: "Can I convert a password-protected PDF?",
    answer:
      "Yes, in two steps. If the PDF needs a password or its settings don't allow copying, unlock it with our Remove password tool, which also works on your device. Then select the unlocked copy here. Only do this if you have the right to copy from the file.",
  },
] as const;

export default function PdfToImagesPage() {
  return (
    <ToolPage
      title="Convert PDF to images"
      promise="Save PDF pages as PNG or JPG pictures. Your file never leaves your browser."
      steps={STEPS}
      faqs={FAQS}
      related={["images-to-pdf", "extract-text", "split-pdf"]}
      howToHeading="How to convert a PDF to images"
      faqHeading="Frequently asked questions about converting PDF to images"
    >
      <ImagesTool />
    </ToolPage>
  );
}
