import type { Metadata } from "next";
import { RemovePasswordTool } from "@/components/remove-password/remove-password-tool";
import { privacyFaq, sizeLimitFaq } from "@/components/tool/tool-copy";
import { ToolPage } from "@/components/tool/tool-page";

export const metadata: Metadata = {
  title: "Remove a password from a PDF, privately",
  description:
    "Save a copy of a protected PDF without its password or restrictions. Free, no sign-up, and your file and password never leave your device.",
};

const STEPS = [
  { title: "Select your PDF", text: "Choose the protected PDF file, or drop it onto the box above." },
  {
    title: "Enter its password",
    text: "Type the password you use to open the file. If it only has restrictions, you don't need one.",
  },
  { title: "Download the unlocked copy", text: "Save the new PDF. It opens without a password." },
] as const;

const FAQS = [
  privacyFaq("removes the password"),
  {
    question: "What happens to the password I type?",
    answer:
      "It is used once, in this tab, to open your file. It is never saved, logged or sent, and it is forgotten when the file is unlocked or you leave the page.",
  },
  {
    question: "Can you open a PDF if I forgot the password?",
    answer: "No. This tool doesn't guess passwords. Ask the person who sent the file for the password or an unprotected copy.",
  },
  {
    question: "What are PDF restrictions?",
    answer:
      "Some PDFs open without a password but don't allow things like editing, printing or copying. This tool can save a copy without those limits. Only do this if you have the right to change the file.",
  },
  {
    question: "Does the PDF change in any other way?",
    answer:
      "No. The pages, form fields and bookmarks stay the same, and your original file isn't changed: you download a new copy. A digital signature will no longer be valid, because any change to a signed PDF breaks it.",
  },
  sizeLimitFaq(),
] as const;

export default function RemovePdfPasswordPage() {
  return (
    <ToolPage
      title="Remove a password from a PDF"
      promise="Unlock a PDF you have the password for. Your file never leaves your browser."
      steps={STEPS}
      faqs={FAQS}
      related={["merge-pdf", "split-pdf", "organize-pdf"]}
      howToHeading="How to remove a password from a PDF"
      faqHeading="Frequently asked questions about removing PDF passwords"
    >
      <RemovePasswordTool />
    </ToolPage>
  );
}
