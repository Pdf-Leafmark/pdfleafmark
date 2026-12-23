import type { Metadata } from "next";
import { RotateTool } from "@/components/rotate/rotate-tool";
import { SELECT_PDF_STEP, privacyFaq, sizeLimitFaq } from "@/components/tool/tool-copy";
import { ToolPage } from "@/components/tool/tool-page";

export const metadata: Metadata = {
  title: "Rotate PDF pages and save them, privately",
  description:
    "Turn one page, some pages or a whole PDF left or right and save it that way. Free, no sign-up, and your file never leaves your device.",
};

const STEPS = [
  SELECT_PDF_STEP,
  {
    title: "Turn the pages",
    text: "Choose which pages to turn, then select Rotate left or Rotate right. To turn a single page, use the button under it.",
  },
  { title: "Save and download", text: "Select Save PDF, then download your rotated file." },
] as const;

const FAQS = [
  privacyFaq("turns the pages"),
  {
    question: "Will the pages stay rotated when I open the PDF again?",
    answer:
      "Yes. The new direction is saved in the PDF itself, so it opens the right way up in other apps and when you share or print it.",
  },
  {
    question: "How do I rotate only the sideways pages?",
    answer:
      "If the sideways pages are wider than they are tall, choose Landscape under Pages to turn, then rotate them. You can also choose odd or even pages, type a range such as 1-3, 5, or use the button under a single page.",
  },
  {
    question: "Are bookmarks and form fields kept?",
    answer:
      "Yes. Only the direction of the pages changes, so bookmarks, form fields and what you typed into them stay in the file. A digital signature will no longer be valid, because any change to a signed PDF breaks it.",
  },
  {
    question: "Does rotating reduce the quality?",
    answer: "No. Text and images are not re-compressed. Your original file isn't changed either: you download a new copy.",
  },
  sizeLimitFaq(),
  {
    question: "Can I rotate password-protected PDFs?",
    answer:
      "Yes, in two steps. Unlock the file with our Remove password tool, which also works on your device, then select the unlocked copy here.",
  },
] as const;

export default function RotatePdfPage() {
  return (
    <ToolPage
      title="Rotate PDF pages"
      promise="Turn one page or all of them. Your file never leaves your browser."
      steps={STEPS}
      faqs={FAQS}
      related={["organize-pdf", "merge-pdf", "split-pdf"]}
      howToHeading="How to rotate a PDF"
      faqHeading="Frequently asked questions about rotating PDFs"
    >
      <RotateTool />
    </ToolPage>
  );
}
