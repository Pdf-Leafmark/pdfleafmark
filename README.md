# PDF Leafmark

**Free PDF tools that run entirely in your browser. Your files never leave your device.**

PDF Leafmark lets you merge, split, and work with PDF files without uploading them anywhere. There is no backend: everything happens on your device, using JavaScript and WebAssembly in your browser. The source code is open so that anyone can check this claim.

> **Status:** early development. Merge, split, organize pages (reorder, rotate, remove), rotate, remove passwords, watermark, add page numbers, annotate, fill forms, extract text, OCR, PDF to images, and images to PDF are available; other tools are planned (see [Roadmap](#roadmap)).

## Why this exists

Most online PDF tools upload your documents to their servers. That is a problem for contracts, medical records, ID scans, and financial documents. PDF Leafmark is private by architecture:

- **No uploads.** PDF bytes, file names, and page contents are never sent to any server.
- **No backend.** The site is a set of static files. There is no server that could receive your files.
- **Open source.** You can read exactly what the code does.
- **Minimal analytics.** Only anonymous counts of which tool is used (never file names or contents). See [Privacy](#privacy).

## Check that your files stay on your device

You do not have to trust us:

1. Open your browser's developer tools and go to the **Network** tab.
2. Use a tool, for example merge two PDFs.
3. Check the requests: none should carry your file. Only the page's own assets and, if enabled, a tiny anonymous analytics event appear.
4. For extra confidence, load the page and then turn off your internet connection. The tools keep working.
5. Read the source in this repository. The PDF logic lives in `lib/pdf/`, and an automated privacy test fails the build if any request carries PDF data.

The footer of the live site shows the commit hash of the deployed build, so you can match what is running to the code in this repository.

## Features

Planned tools (checked items are implemented):

- [x] Merge PDFs
- [x] Split PDFs
- [x] Reorder, rotate, and remove pages
- [x] Rotate whole PDFs or chosen pages, keeping bookmarks and form fields
- [x] Remove passwords and restrictions
- [x] Extract text
- [x] Watermark with text or an image
- [x] Add page numbers, with separate numbering for parts such as a preface
- [x] Annotate: highlight, text, drawing, shapes, images, sticky notes and signatures
- [x] Fill in forms, with signatures and an answers file to use again
- [x] Compress: levels, own settings or a size limit
- [x] OCR for scanned documents, in 13 languages
- [x] Save pages as PNG or JPG images, or as one long image
- [x] Turn images into a PDF, with cropping, paper sizes and several images per page

## Tech stack

- [Next.js](https://nextjs.org/) 16 (App Router) with **static export**
- React 19, TypeScript, [Tailwind CSS](https://tailwindcss.com/) 4, [shadcn/ui](https://ui.shadcn.com/) (Radix), [dnd-kit](https://dndkit.com/), [lucide-react](https://lucide.dev/)
- [`pdf-lib`](https://pdf-lib.js.org/) for creating and modifying PDFs
- [`pdfjs-dist`](https://mozilla.github.io/pdf.js/) (pdf.js) for rendering and text extraction
- [qpdf](https://github.com/qpdf/qpdf), compiled to WebAssembly by [`@neslinesli93/qpdf-wasm`](https://github.com/neslinesli93/qpdf-wasm), for opening protected PDFs and compressing
- [`tesseract.js`](https://github.com/naptha/tesseract.js) (Tesseract compiled to WebAssembly) for OCR, with one self-hosted model per language
- [`fflate`](https://github.com/101arrowz/fflate) for building ZIP files of split PDFs and page images
- [Vitest](https://vitest.dev/) for unit tests and [Playwright](https://playwright.dev/) for end-to-end tests
- [Cloudflare Pages](https://pages.cloudflare.com/) for hosting static files
- [pnpm](https://pnpm.io/) as the package manager

## Getting started

### Requirements

- **Node.js 24 or newer**
- **pnpm**, at the version pinned in the `packageManager` field of `package.json` (for example via [Corepack](https://nodejs.org/api/corepack.html) or the [pnpm installation guide](https://pnpm.io/installation))

Please use pnpm only. Do not use npm or yarn, and do not commit another lockfile.

### Install and run

```bash
git clone https://github.com/Pdf-Leafmark/pdfleafmark.git
cd pdfleafmark
pnpm install
pnpm dev
```

Then open <http://localhost:3000>.

### Commands

| Command | What it does |
| --- | --- |
| `pnpm dev` | Copies pdf.js, qpdf and Tesseract assets, then starts the development server |
| `pnpm build` | Production build (static export into `out/`), including the post-build steps |
| `pnpm serve` | Serves the built `out/` folder locally, to preview what is deployed |
| `pnpm lint` | Runs ESLint |
| `pnpm typecheck` | Generates Next.js types and runs the TypeScript compiler |
| `pnpm test` | Runs unit tests once (Vitest) |
| `pnpm test:watch` | Runs unit tests in watch mode |
| `pnpm test:e2e` | Runs end-to-end tests (Playwright) |
| `pnpm test:all` | Runs unit tests, then end-to-end tests |
| `pnpm licenses:list` | Lists the licenses of production dependencies |

Always build with `pnpm build`, not a bare `next build`. The `build` script runs extra steps that the production site depends on.

## Project structure

```text
app/           # Next.js routes: one page per tool (e.g. merge-pdf, split-pdf)
components/    # UI and tool components (client components)
lib/pdf/       # Pure PDF logic (merge, split, extract, ...), tested in Node
workers/       # Web Worker entry points for heavy processing
scripts/       # Build helpers run by `pnpm build` and `pnpm serve`
public/        # Static assets and headers
```

The layout may change as the project grows. [AGENTS.md](AGENTS.md) describes the conventions in detail.

## Testing

- **Unit tests** cover the PDF logic in `lib/pdf/`, using PDFs generated in code instead of committed files.
- **End-to-end tests** run in real browsers against the built static site.
- **Privacy test:** every tool flow records network requests and fails if any request carries PDF data or goes to an unexpected origin. A change that breaks this test must not be merged.

```bash
pnpm test        # unit tests
pnpm build       # build the static site first
pnpm test:e2e    # end-to-end tests
```

## Deployment

The site is deployed to **Cloudflare Pages** as plain static files, built from this repository.

| Setting | Value |
| --- | --- |
| Build command | `pnpm build` |
| Build output directory | `out` |
| Node version | `NODE_VERSION=24` |

Headers and redirects live in `public/_headers` and `public/_redirects`. There is no server-side code in production.

## Privacy

- Your PDF files are processed locally in your browser and are never uploaded.
- File names, page contents, and passwords are never stored, logged, or sent anywhere.
- The site uses privacy-friendly, cookieless analytics that count which tool is used, how often, and from which country. No file data or personal information is included.
- There are no ads, session recorders, or third-party trackers.

A full privacy page on the site lists exactly what is collected.

## Security

If you find a vulnerability, please **do not open a public issue**. Report it privately as described in [SECURITY.md](SECURITY.md), or email `contact@pdfleafmark.com`.

Security-minded design choices include a strict Content-Security-Policy, self-hosted libraries and WebAssembly (no CDN scripts), and treating all text extracted from PDFs as untrusted.

## Contributing

Contributions are welcome, as long as they keep the privacy promise. Please read [CONTRIBUTING.md](CONTRIBUTING.md) first. Key points:

- Commits must be signed off (`git commit -s`) under the Developer Certificate of Origin.
- No code that uploads files, adds a backend, or adds third-party scripts or trackers.
- Add or update tests with every change, and make sure `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm test:e2e`, and `pnpm build` pass.

AI coding agents should read [AGENTS.md](AGENTS.md) (and [CLAUDE.md](CLAUDE.md) for Claude Code).

## Roadmap

1. Merge and split (done)
2. Page reorder, rotate, and remove (done)
3. Watermark (done), page numbers (done), annotate (done), and form fill (done)
4. Compress (done)
5. OCR (done)
6. PDF to images (done) and images to PDF (done)

## License

Copyright (C) 2026 Towhidul Bashar

This project is licensed under the **GNU Affero General Public License v3.0 only** (`AGPL-3.0-only`). See [LICENSE](LICENSE) for the full text. In short: you may use, study, and modify the code, but if you run a modified version as a public service you must publish your changes under the same license.

Third-party libraries keep their own licenses (MIT, ISC, Apache-2.0). Their notices are listed on the site's third-party licenses page. The fonts are under the SIL Open Font License; see [public/licenses/fonts.txt](public/licenses/fonts.txt).

### Trademarks

The **name, logo, and domain** are not covered by the AGPL. If you fork this project or run your own copy, please use a different name and logo, and do not suggest that your version is the official one.

## Contact

- General: `contact@pdfleafmark.com`
- Security: `contact@pdfleafmark.com`
