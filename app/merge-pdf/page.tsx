import type { Metadata } from "next";
import { MergeTool } from "@/components/merge/merge-tool";
import { ToolPage } from "@/components/tool/tool-page";

export const metadata: Metadata = {
  title: "Merge PDF files privately in your browser",
  description:
    "Combine several PDFs into one file, in the order you choose. Free, no sign-up, and your files never leave your device.",
};

const STEPS = [
  { title: "Select your PDFs", text: "Choose two or more PDF files, or drop them onto the box above." },
  { title: "Put them in order", text: "Drag files into place or use the up and down arrows. Remove any you don't need." },
  { title: "Merge and download", text: "Select Merge PDFs, then save the combined file to your device." },
] as const;

const FAQS = [
  {
    question: "Are my files sent to a server?",
    answer:
      "No. Your browser reads the files from your device and merges them inside this tab. Nothing is sent to us or anyone else, so the tool keeps working even if you go offline after the page loads.",
  },
  {
    question: "Is there a limit on how many files or pages I can merge?",
    answer:
      "There is no limit on the number of files or pages, but everything happens in your browser's memory, so the files can add up to 300 MB at most. Very large files can be slow on phones and older computers.",
  },
  {
    question: "Can I merge password-protected PDFs?",
    answer:
      "Yes, in two steps. Protected files are marked in the list with a link to our Remove password tool, which also works on your device. Unlock the file there, then add the unlocked copy here.",
  },
  {
    question: "Will the merged PDF keep the original quality?",
    answer: "Yes. Pages are copied as they are, without re-compressing text or images.",
  },
] as const;

export default function MergePdfPage() {
  return (
    <ToolPage
      title="Merge PDF files"
      promise="Combine PDFs in the order you want. Your files never leave your browser."
      steps={STEPS}
      faqs={FAQS}
      related={["split-pdf", "organize-pdf", "images-to-pdf"]}
      howToHeading="How to merge PDF files"
      faqHeading="Frequently asked questions about merging PDFs"
    >
      <MergeTool />
    </ToolPage>
  );
}
