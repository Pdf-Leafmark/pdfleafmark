import type { Metadata } from "next";
import { AnnotateTool } from "@/components/annotate/annotate-tool";
import { privacyFaq, sizeLimitFaq } from "@/components/tool/tool-copy";
import { ToolPage } from "@/components/tool/tool-page";

export const metadata: Metadata = {
  title: "Annotate a PDF, privately",
  description:
    "Highlight, write, draw, sign, and add notes or images to a PDF. Free, no sign-up, and your file never leaves your device.",
};

const STEPS = [
  { title: "Select your PDF", text: "Choose a PDF file, or drop it onto the box above. The first page opens, ready to annotate." },
  {
    title: "Add your annotations",
    text: "Pick a tool, then drag across words to highlight them, or select a spot to add text, a note, an image or your signature. Undo, redo and delete are above the tools.",
  },
  { title: "Save and download", text: "Select Save PDF, then download your new file. Your original stays as it was." },
] as const;

const FAQS = [
  privacyFaq("adds the annotations"),
  {
    question: "Can other people change or remove my annotations?",
    answer:
      "Yes. They are saved as standard PDF annotations, so anyone with a PDF editor can move, copy or delete them, including signatures. That also means you can still adjust them in another PDF app.",
  },
  {
    question: "Is my signature legally binding?",
    answer:
      "The signature here is a picture of your signature, not a certificate-based digital signature. It doesn't prove who signed or whether the file was changed afterwards. Whether a picture is enough depends on your country and the document, so check if it matters.",
  },
  {
    question: "Is my signature stored anywhere?",
    answer: "No. It is only kept in this tab's memory while you work, and is gone when you start over or close the tab.",
  },
  {
    question: "Can I hide private information by covering it with a shape?",
    answer:
      "No. A shape or highlight only sits on top. The text under it is still in the file, and anyone can move the shape, or select and copy the text. Don't use this tool to black out private details.",
  },
  {
    question: "Why does a note look different in my PDF app?",
    answer:
      "Your app opens notes its own way. The icon stays where you put it, but the size, place and see-through look of the open card can differ.",
  },
  {
    question: "Can I highlight a scanned PDF?",
    answer:
      "Yes. A scan is a picture without selectable text, so highlights can't snap to the words. Drag a box over them instead, or make the scan searchable with our OCR PDF tool first.",
  },
  {
    question: "Which fonts, colours and languages can I use?",
    answer:
      "There are twelve fonts, and you can pick any colour or type its code. You can write in any language your device can show. If the chosen font doesn't have the letters, your device's own font is used for them.",
  },
  {
    question: "What happens to the rest of my PDF?",
    answer:
      "Its text, links, form fields and existing annotations are kept. Annotations that are already in the file can't be changed here. An existing digital signature may no longer be valid, because any change to a signed PDF can break it.",
  },
  sizeLimitFaq(),
  {
    question: "Can I annotate a password-protected PDF?",
    answer:
      "Yes, in two steps. Unlock the file with our Remove password tool, which also works on your device, then select the unlocked copy here.",
  },
] as const;

export default function AnnotatePdfPage() {
  return (
    <ToolPage
      title="Annotate a PDF"
      promise="Highlight, write, draw, sign and add notes. Your file never leaves your browser."
      steps={STEPS}
      faqs={FAQS}
      related={["watermark-pdf", "organize-pdf", "extract-text"]}
      howToHeading="How to annotate a PDF"
      faqHeading="Frequently asked questions about PDF annotations"
    >
      <AnnotateTool />
    </ToolPage>
  );
}
