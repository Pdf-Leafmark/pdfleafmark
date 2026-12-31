import type { Metadata } from "next";
import { ImagesToPdfTool } from "@/components/images-to-pdf/images-to-pdf-tool";
import { ToolPage } from "@/components/tool/tool-page";

export const metadata: Metadata = {
  title: "Convert images to PDF: JPG, PNG and more, privately",
  description:
    "Turn JPG, PNG, WebP and other images into a PDF. Reorder, rotate and crop them, and choose the page size. Free, no sign-up, and your photos never leave your device.",
};

const STEPS = [
  {
    title: "Select your images",
    text: "Choose photos, scans or screenshots, or drop them onto the box above. You can add more at any time.",
  },
  {
    title: "Arrange them",
    text: "Drag the images into order, then rotate or crop them. Pick a page size, margins and how many images go on each page.",
  },
  { title: "Create and download", text: "Select Create PDF, then download one PDF, or a separate PDF for each page in a ZIP file." },
] as const;

const FAQS = [
  {
    question: "Are my photos sent to a server?",
    answer:
      "No. Your browser reads the images from your device and makes the PDF inside this tab. Nothing is sent to us or anyone else.",
  },
  {
    question: "Which image formats can I use?",
    answer:
      "JPG, PNG, WebP, GIF, BMP and AVIF. From an animated image, only the first picture is used. You can mix formats in one PDF.",
  },
  {
    question: "Can I convert HEIC photos from an iPhone?",
    answer:
      "Yes, if your browser can open them. Safari can, but Chrome, Edge and Firefox usually can't. In those browsers, save the photo as JPG first.",
  },
  {
    question: "Do my images lose quality?",
    answer:
      "With Original, JPG photos go into the PDF exactly as they are, and PNG images keep every pixel. Cropped photos and some other formats are saved again in high quality. Smaller file makes large photos smaller, which is handy for email.",
  },
  {
    question: "Does the PDF show where a photo was taken?",
    answer:
      "No. Photos often contain hidden details, such as the place, the date and the camera. The tool leaves them out of the PDF. When you crop an image, the parts you cut off are left out too.",
  },
  {
    question: "Which page size should I choose?",
    answer:
      "Fit to image gives each page the shape of its image, which is best for reading on a screen. If you plan to print, choose your paper: A4 in most countries, or Letter in the United States and Canada. Sizes from A0 to A6, Legal, Tabloid, Executive and Half Letter are there too.",
  },
  {
    question: "Can I put several images on one page?",
    answer:
      "Yes, up to 20. The tool arranges them in rows, so that they are as large as possible. This works well for receipts and for both sides of a card.",
  },
  {
    question: "Is there a size limit?",
    answer:
      "Everything happens in your browser's memory, so you can add up to 500 images and 300 MB in total. Many large photos can be slow on phones and older computers.",
  },
] as const;

export default function ImagesToPdfPage() {
  return (
    <ToolPage
      title="Convert images to PDF"
      promise="Turn photos and scans into a PDF. Your files never leave your browser."
      steps={STEPS}
      faqs={FAQS}
      related={["pdf-to-images", "merge-pdf", "ocr-pdf"]}
      howToHeading="How to convert images to a PDF"
      faqHeading="Frequently asked questions about converting images to PDF"
    >
      <ImagesToPdfTool />
    </ToolPage>
  );
}
