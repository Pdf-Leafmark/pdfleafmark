/**
 * The single list of tools shown in the header menu and on the homepage.
 * Set `available: true` once a tool's route exists.
 */

export type ToolGroup = "Organize" | "Edit" | "Convert / Extract";

export interface Tool {
  slug: string;
  name: string;
  description: string;
  group: ToolGroup;
  available: boolean;
}

export const TOOL_GROUPS: readonly ToolGroup[] = [
  "Organize",
  "Edit",
  "Convert / Extract",
];

export const TOOLS: readonly Tool[] = [
  {
    slug: "merge-pdf",
    name: "Merge PDF",
    description: "Combine several PDF files into one, in the order you choose.",
    group: "Organize",
    available: true,
  },
  {
    slug: "split-pdf",
    name: "Split PDF",
    description: "Pull pages out of a PDF or split it into separate files.",
    group: "Organize",
    available: true,
  },
  {
    slug: "organize-pdf",
    name: "Organize pages",
    description: "Reorder, rotate, duplicate or delete pages, and add blank ones.",
    group: "Organize",
    available: true,
  },
  {
    slug: "rotate-pdf",
    name: "Rotate PDF",
    description: "Turn single pages or the whole document the right way up.",
    group: "Organize",
    available: true,
  },
  {
    slug: "remove-pdf-password",
    name: "Remove password",
    description: "Save a copy of a protected PDF that opens without a password.",
    group: "Edit",
    available: true,
  },
  {
    slug: "compress-pdf",
    name: "Compress PDF",
    description: "Make a PDF smaller so it is easier to email or share.",
    group: "Edit",
    available: false,
  },
  {
    slug: "watermark-pdf",
    name: "Add watermark",
    description: "Stamp text or an image across your pages.",
    group: "Edit",
    available: false,
  },
  {
    slug: "add-page-numbers",
    name: "Add page numbers",
    description: "Number your pages and choose where the numbers go.",
    group: "Edit",
    available: false,
  },
  {
    slug: "annotate-pdf",
    name: "Annotate PDF",
    description: "Add text, highlights, shapes and images to any page.",
    group: "Edit",
    available: false,
  },
  {
    slug: "fill-pdf-form",
    name: "Fill PDF forms",
    description: "Type into form fields and save a filled-in copy.",
    group: "Edit",
    available: false,
  },
  {
    slug: "extract-text",
    name: "Extract text",
    description: "Copy the text out of a PDF as plain text.",
    group: "Convert / Extract",
    available: true,
  },
  {
    slug: "ocr-pdf",
    name: "OCR PDF",
    description: "Recognise text in scanned PDFs so you can search and copy it.",
    group: "Convert / Extract",
    available: false,
  },
  {
    slug: "pdf-to-images",
    name: "PDF to images",
    description: "Save each page as a PNG or JPG image.",
    group: "Convert / Extract",
    available: false,
  },
  {
    slug: "images-to-pdf",
    name: "Images to PDF",
    description: "Turn photos and scans into a single PDF.",
    group: "Convert / Extract",
    available: false,
  },
];

export function toolHref(tool: Tool): string {
  return `/${tool.slug}/`;
}

export function toolsByGroup(group: ToolGroup): Tool[] {
  return TOOLS.filter((tool) => tool.group === group);
}
