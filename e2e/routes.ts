/** Every prerendered route and its expected h1. Add each new tool page here. */
export const ROUTES = [
  { path: "/", h1: "PDF tools that never send your files anywhere" },
  { path: "/privacy/", h1: "Privacy" },
  { path: "/verify/", h1: "Check that your files stay on your device" },
  { path: "/merge-pdf/", h1: "Merge PDF files" },
  { path: "/split-pdf/", h1: "Split PDF files" },
  { path: "/organize-pdf/", h1: "Organize PDF pages" },
  { path: "/rotate-pdf/", h1: "Rotate PDF pages" },
  { path: "/watermark-pdf/", h1: "Add a watermark to a PDF" },
  { path: "/add-page-numbers/", h1: "Add page numbers to a PDF" },
  { path: "/annotate-pdf/", h1: "Annotate a PDF" },
  { path: "/fill-pdf-form/", h1: "Fill in a PDF form" },
  { path: "/remove-pdf-password/", h1: "Remove a password from a PDF" },
  { path: "/compress-pdf/", h1: "Compress PDF files" },
  { path: "/extract-text/", h1: "Extract text from a PDF" },
  { path: "/ocr-pdf/", h1: "Make a scanned PDF searchable" },
  { path: "/pdf-to-images/", h1: "Convert PDF to images" },
] as const;
