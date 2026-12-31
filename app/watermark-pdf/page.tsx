import type { Metadata } from "next";
import { privacyFaq, sizeLimitFaq } from "@/components/tool/tool-copy";
import { ToolPage } from "@/components/tool/tool-page";
import { WatermarkTool } from "@/components/watermark/watermark-tool";

export const metadata: Metadata = {
  title: "Add a watermark to a PDF, privately",
  description:
    "Stamp text or a logo on your PDF pages. Choose the font, colour, size and position. Free, no sign-up, and your file never leaves your device.",
};

const STEPS = [
  { title: "Select your PDF", text: "Choose a PDF file, or drop it onto the box above. You'll see a large preview of the page." },
  {
    title: "Design the watermark",
    text: "Type your text or choose an image. Set the font, colour, size, opacity and angle, then drag it into place or repeat it over the page.",
  },
  { title: "Save and download", text: "Choose which pages to mark, select Save PDF, then download your new file." },
] as const;

const FAQS = [
  privacyFaq("adds the watermark"),
  {
    question: "Can someone remove the watermark?",
    answer:
      "Yes, someone with a PDF editor can. A watermark shows who a document belongs to and discourages copying, but it doesn't lock the file. A repeated watermark is harder to remove or crop out.",
  },
  {
    question: "Can I use my logo?",
    answer:
      "Yes. Choose Image, then select a PNG or JPG file. A PNG with a transparent background usually looks best, because a JPG always has a solid background.",
  },
  {
    question: "Which fonts, colours and languages can I use?",
    answer:
      "There are twelve fonts, and you can pick any colour or type its code. You can write in any language your device can show. If the chosen font doesn't have the letters, your device's own font is used for them.",
  },
  {
    question: "Can I mark only some of the pages?",
    answer: "Yes. Choose all, odd or even pages, or type a range such as 1-3, 5.",
  },
  {
    question: "Does the watermark change the text in my PDF?",
    answer:
      "No. It is added on top as a picture, so your text stays searchable and the watermark itself can't be selected. Bookmarks and form fields are kept. A digital signature will no longer be valid, because any change to a signed PDF breaks it.",
  },
  sizeLimitFaq(),
  {
    question: "Can I add a watermark to a password-protected PDF?",
    answer:
      "Yes, in two steps. Unlock the file with our Remove password tool, which also works on your device, then select the unlocked copy here.",
  },
] as const;

export default function WatermarkPdfPage() {
  return (
    <ToolPage
      title="Add a watermark to a PDF"
      promise="Stamp text or a logo on your pages. Your file never leaves your browser."
      steps={STEPS}
      faqs={FAQS}
      related={["add-page-numbers", "organize-pdf", "merge-pdf"]}
      howToHeading="How to add a watermark to a PDF"
      faqHeading="Frequently asked questions about PDF watermarks"
    >
      <WatermarkTool />
    </ToolPage>
  );
}
