import type { Metadata } from "next";
import { FillFormTool } from "@/components/fill-form/fill-form-tool";
import { privacyFaq, sizeLimitFaq } from "@/components/tool/tool-copy";
import { ToolPage } from "@/components/tool/tool-page";

export const metadata: Metadata = {
  title: "Fill in a PDF form, privately",
  description:
    "Type into PDF form fields, tick boxes, sign and save a filled-in copy. Free, no sign-up, and your answers never leave your device.",
};

const STEPS = [
  { title: "Select your PDF form", text: "Choose a PDF file, or drop it onto the box above. Its fields are highlighted on the page." },
  {
    title: "Fill in the fields",
    text: "Type straight onto the page. Press Tab or select Next to move to the next field, also on other pages. Required fields are marked.",
  },
  {
    title: "Save and download",
    text: "Select Save PDF, then download the filled-in copy. Lock the answers first if nobody should be able to fill in the fields again.",
  },
] as const;

const FAQS = [
  privacyFaq("fills in the form"),
  {
    question: "Why does it say that my PDF has no fillable fields?",
    answer:
      "Many forms are only made for printing, or are scans. They look like forms but have no real fields inside. Use our Annotate tool to place text and a signature anywhere on the page.",
  },
  {
    question: "What does locking the answers do?",
    answer:
      "It turns the fields into normal page content, so they can't be filled in again. It isn't a password: someone with a PDF editor can still change the page. Without it, you or someone else can open the copy and change the answers.",
  },
  {
    question: "Can I sign the form?",
    answer:
      "Yes, if it has a signature field. You can draw, type or add a picture of your signature. It is a picture, not a certificate-based digital signature, so check whether that is enough for your document.",
  },
  {
    question: "Can I finish the form later?",
    answer:
      "Yes. Save the PDF without locking the answers and open that copy here again, or export your answers to a file and import them into the same form. The answers file isn't encrypted, so keep it somewhere safe. Nothing is stored in your browser.",
  },
  {
    question: "Why aren't totals calculated for me?",
    answer:
      "Some forms contain small programs that add up numbers or check answers. For your safety, programs inside a PDF are never run here, so type in the totals yourself.",
  },
  {
    question: "Which languages can I type in?",
    answer: "Any language that your device can show.",
  },
  {
    question: "What happens to a form that is already signed?",
    answer:
      "The existing signature field is left alone, but any change to a digitally signed PDF can make that signature invalid. If you lock the answers, the signature becomes a picture on the page and can't be verified any more. Your original file stays as it was.",
  },
  sizeLimitFaq(),
  {
    question: "Can I fill in a password-protected PDF?",
    answer:
      "Yes, in two steps. Unlock the file with our Remove password tool, which also works on your device, then select the unlocked copy here.",
  },
] as const;

export default function FillPdfFormPage() {
  return (
    <ToolPage
      title="Fill in a PDF form"
      promise="Type your answers, sign and save a copy. Your file never leaves your browser."
      steps={STEPS}
      faqs={FAQS}
      related={["annotate-pdf", "remove-pdf-password", "merge-pdf"]}
      howToHeading="How to fill in a PDF form"
      faqHeading="Frequently asked questions about PDF forms"
    >
      <FillFormTool />
    </ToolPage>
  );
}
