import type { Metadata } from "next";
import { PageNumbersTool } from "@/components/page-numbers/page-numbers-tool";
import { privacyFaq, sizeLimitFaq } from "@/components/tool/tool-copy";
import { ToolPage } from "@/components/tool/tool-page";

export const metadata: Metadata = {
  title: "Add page numbers to a PDF, privately",
  description:
    "Number the pages of a PDF: 1, 2, 3, Page 1 of 10, i, ii, iii or your own text. Separate numbering for a preface. Free, no sign-up, and your file never leaves your device.",
};

const STEPS = [
  { title: "Select your PDF", text: "Choose a PDF file, or drop it onto the box above. You'll see a large preview of the page." },
  {
    title: "Set up the numbers",
    text: "Pick a position, format, font and colour. Select Add section if part of the document needs its own numbering.",
  },
  { title: "Save and download", text: "Check the preview, select Save PDF, then download your new file." },
] as const;

const FAQS = [
  privacyFaq("adds the page numbers"),
  {
    question: "How do I leave out the cover?",
    answer:
      "Under Pages, start at page 2, for example 2-10. Page 2 then shows number 1. To show 2 instead, change Start at to 2.",
  },
  {
    question: "Can I use i, ii, iii for the preface and 1, 2, 3 for the chapters?",
    answer:
      "Yes. Add a section for each part. Every section has its own pages, number style, start number and look. Position, size and margin are the same for all of them.",
  },
  {
    question: "Can I write my own text around the number?",
    answer:
      "Yes. Choose Custom and type your text. Use {n} for the page number and {total} for the last number, such as Draft {n} / {total}. Western letters are supported.",
  },
  {
    question: "What does the total in Page 1 of 10 count?",
    answer: "It is the last number in the section, so it always matches the numbers people see on the pages.",
  },
  {
    question: "Can I replace page numbers that are already there?",
    answer:
      "The tool doesn't remove old numbers. If you put the new number in the same place, the white background can cover a small one. The old number stays in the file underneath, so people can still find it by searching.",
  },
  {
    question: "Do bookmarks, links and form fields still work?",
    answer:
      "Yes, they are kept, and your text stays searchable. A digital signature will no longer be valid, because any change to a signed PDF breaks it.",
  },
  sizeLimitFaq(),
  {
    question: "Can I number a password-protected PDF?",
    answer:
      "Yes, in two steps. Unlock the file with our Remove password tool, which also works on your device, then select the unlocked copy here.",
  },
] as const;

export default function AddPageNumbersPage() {
  return (
    <ToolPage
      title="Add page numbers to a PDF"
      promise="Choose where the numbers go and how they look. Your file never leaves your browser."
      steps={STEPS}
      faqs={FAQS}
      related={["organize-pdf", "merge-pdf", "watermark-pdf"]}
      howToHeading="How to add page numbers to a PDF"
      faqHeading="Frequently asked questions about page numbers"
    >
      <PageNumbersTool />
    </ToolPage>
  );
}
