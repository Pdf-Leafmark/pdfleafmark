import type { Metadata } from "next";
import { OrganizeTool } from "@/components/organize/organize-tool";
import { SELECT_PDF_STEP, privacyFaq, sizeLimitFaq } from "@/components/tool/tool-copy";
import { ToolPage } from "@/components/tool/tool-page";

export const metadata: Metadata = {
  title: "Organize PDF pages: reorder, rotate and delete pages privately",
  description:
    "Reorder, rotate, duplicate or delete PDF pages and add blank pages, with drag and drop. Free, no sign-up, and your file never leaves your device.",
};

const STEPS = [
  SELECT_PDF_STEP,
  {
    title: "Arrange the pages",
    text: "Drag pages into a new order, or use each page's buttons to rotate, duplicate or delete it. Choose Select pages to change many at once.",
  },
  { title: "Save and download", text: "Select Save PDF, then download your organized file." },
] as const;

const FAQS = [
  privacyFaq("rearranges it"),
  {
    question: "How do I move a page without dragging?",
    answer:
      "Open the page's More actions menu (the … button) and choose Move left, Move right, Move to start or Move to end. With a keyboard, you can also focus a page's drag handle, press Space, move it with the arrow keys and press Space again.",
  },
  {
    question: "How do I delete or rotate many pages at once?",
    answer:
      "Choose Select pages, tap the pages you want, then use Rotate, Duplicate or Delete in the bar at the bottom. Choose Done selecting to go back.",
  },
  {
    question: "Can I undo a change?",
    answer:
      "Yes. Undo reverses your last change, one step at a time, and Reset brings back the original pages. Your original file is never changed: you download a new copy.",
  },
  sizeLimitFaq(),
  {
    question: "Can I organize password-protected PDFs?",
    answer:
      "Yes, in two steps. Unlock the file with our Remove password tool, which also works on your device, then select the unlocked copy here.",
  },
  {
    question: "Will the pages keep their quality?",
    answer: "Yes. Pages are copied as they are, without re-compressing text or images. Rotating a page only changes which way up it is shown.",
  },
] as const;

export default function OrganizePdfPage() {
  return (
    <ToolPage
      title="Organize PDF pages"
      promise="Reorder, rotate, duplicate or delete pages. Your file never leaves your browser."
      steps={STEPS}
      faqs={FAQS}
      related={["merge-pdf", "add-page-numbers", "rotate-pdf"]}
      howToHeading="How to organize the pages of a PDF"
      faqHeading="Frequently asked questions about organizing PDF pages"
    >
      <OrganizeTool />
    </ToolPage>
  );
}
