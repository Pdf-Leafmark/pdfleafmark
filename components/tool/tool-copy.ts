import type { Faq, HowToStep } from "@/components/tool/tool-page";

/** Wording shared by the tool pages that open one PDF, so the promises stay the same on each. */

export const SELECT_PDF_STEP: HowToStep = {
  title: "Select your PDF",
  text: "Choose a PDF file, or drop it onto the box above. You'll see a preview of every page.",
};

/**
 * @param action What the browser does with the file, e.g. "splits it".
 * @param consequence What that means for the visitor.
 */
export function privacyFaq(
  action: string,
  consequence = "so the tool keeps working even if you go offline after the page loads",
): Faq {
  return {
    question: "Is my PDF sent to a server?",
    answer: `No. Your browser reads the file from your device and ${action} inside this tab. Nothing is sent to us or anyone else, ${consequence}.`,
  };
}

/** @param slowCases What can be slow on phones and older computers. */
export function sizeLimitFaq(slowCases = "Very large files"): Faq {
  return {
    question: "Is there a size limit?",
    answer: `Everything happens in your browser's memory, so a file can be up to 300 MB. ${slowCases} can be slow on phones and older computers.`,
  };
}
