# AGENTS.md

Guidance for AI coding agents working on this repository.

## Project overview

A website offering PDF tools (merge, split, extract, edit, and later compress, watermark, form-fill, OCR) that runs **entirely in the user's browser**. PDF files are never uploaded to any server. This is the core selling point and must never be broken.

The project is built and maintained by a single developer, so prefer simple, low-maintenance solutions over clever ones.

## Tech stack

- **Next.js** (App Router) with **static export** (`output: 'export'` in the Next.js config file). No Node server in production.
- **TypeScript**, **React 19**, **Tailwind CSS 4**
- **pnpm** as the package manager, Node `>=24` (see `package.json`)
- PDF libraries (all client-side):
  - `pdf-lib`: merge, split, reorder, watermark, form-fill
  - `pdfjs-dist` (pdf.js): rendering and previews, text extraction
  - `tesseract.js`: OCR (later)
  - Ghostscript WASM or similar: compression (later)
- Analytics: privacy-friendly, cookieless service (Umami or Plausible). No custom backend.
- Hosting: static files on **Cloudflare Pages**.

## Package manager and commands

Use **pnpm only**. The version is pinned in the `packageManager` field of `package.json`, and Node must be `>=24` (`engines`). Do not use `npm`, `yarn`, or `npx`, and do not create any other lockfile. For one-off tools use `pnpm dlx`. Add dependencies with `pnpm add` and commit `pnpm-lock.yaml`.

| Command | What it does |
| --- | --- |
| `pnpm dev` | Copies pdf.js assets (`scripts/copy-pdfjs-assets.mjs`), then starts `next dev` |
| `pnpm build` | Production build: copies pdf.js assets, runs `next build`, then `scripts/fix-segment-prefetch.mjs` and `scripts/csp-hashes.mjs` |
| `pnpm serve` | Serves the static `out/` folder locally (`scripts/serve-out.mjs`) |
| `pnpm lint` | ESLint |
| `pnpm typecheck` | `next typegen` followed by `tsc --noEmit` |
| `pnpm test` / `pnpm test:watch` | Vitest unit tests (run once / watch mode) |
| `pnpm test:e2e` | Playwright end-to-end tests |
| `pnpm test:all` | Unit tests, then end-to-end tests |
| `pnpm licenses:list` | Prints the licenses of production dependencies |

Rules:

- **Always build with `pnpm build`, never bare `next build`.** The helper scripts around `next build` are part of the production build, and skipping them can break the deployed site (missing pdf.js assets, prefetch files, or CSP hashes).
- Do not remove, reorder, or bypass the helper scripts in `build` without asking. Read a script before changing anything it depends on.

## Hard rules

1. **No file upload, ever.** Never send PDF bytes, file names, page contents, or metadata to any server, API, or third party. Do not add server routes, API routes, or server actions that handle user files.
2. **No backend.** Do not introduce a database, server, or server-side processing. If something seems to need one (accounts, payments, license keys), stop and ask first.
3. **Stay compatible with static export.** Do not use features that require a running Next.js server (API routes, middleware, `getServerSideProps`, dynamic rendering without `generateStaticParams`, the default image optimizer, etc.).
4. **Analytics must stay harmless.** Only send event names and non-sensitive values (tool used, number of files, page-count range, success or failure). Never include file names, contents, or anything derived from the document.
5. **The repository is public.** Never commit secrets, API keys, tokens, private notes, personal data, or real user documents (including sample PDFs). Test fixtures must be generated in code or contain no private information.
6. **Keep the license intact.** The project is AGPL-3.0-only. Do not add dependencies with incompatible licenses, remove license or notice files, or change the license. See the Licensing section.

## Architecture conventions

- **One route per tool**, for SEO: `/merge-pdf`, `/split-pdf`, `/compress-pdf`, etc. Each page must have real text content prerendered at build time (static HTML), a unique `<title>`, and a meta description.
- **Page shell is static; the tool is client-side.** Tool components use `'use client'`. Heavy browser-only libraries (`pdfjs-dist`, `pdf-lib`, `tesseract.js`) must be loaded with dynamic imports (`next/dynamic` with `ssr: false` where needed), never at the top level of a server-rendered module.
- **Run heavy work in Web Workers** so the UI never freezes on large PDFs.
- **Keep PDF logic in plain TypeScript modules** (for example `lib/pdf/merge.ts`) separate from React components, so it is testable and framework-independent.
- **Be honest about limits.** Browser memory is limited (roughly 2-4 GB). Handle large files with chunking, progress indicators, and clear size-limit messages instead of crashing the tab.
- **Test on Safari and mobile** early; WASM memory behavior differs from Chrome.
- Do not promise or build true paragraph-reflow text editing of existing PDF text. Editing means adding content (text, annotations, watermarks, images), reordering/removing pages, and filling forms.

## Build and deployment (Cloudflare Pages)

The site is deployed to **Cloudflare Pages** as plain static files.

| Setting                | Value                                                                 |
| ---                    | ---                                                                   |
| Framework preset       | Next.js (Static HTML Export)                                          |
| Build command          | `pnpm build`                                                          |
| Build output directory | `out`                                                                 |
| Root directory         | repository root                                                       |
| Package manager        | pnpm, version pinned by `packageManager`; check the build log that Cloudflare uses that version |
| Node version           | `NODE_VERSION=24` (matches `engines.node >=24`); set as a Cloudflare environment variable or in `.nvmrc` |

Required settings for static export, in the project's Next.js config file (`next.config.ts`, `.js`, or `.mjs`; the example is CommonJS, so use `export default` in a `.ts` or `.mjs` file):

```js
/** @type {import('next').NextConfig} */
module.exports = {
  output: 'export',        // generates static files into /out
  images: { unoptimized: true }, // default image optimizer needs a server
  trailingSlash: true,     // /merge-pdf/ -> merge-pdf/index.html, avoids 404s on static hosts
}
```

Deployment rules:

- Deploy by connecting the Git repository to Cloudflare Pages: every push to the main branch deploys to production, and every other branch or PR gets a preview URL.
- Do not use Cloudflare Functions, Workers, or any server-side code for handling user files. Serverless code is only acceptable for non-file concerns (for example license checks) and only after asking first.
- Custom headers and redirects go in `public/_headers` and `public/_redirects`.
- Set security headers in `public/_headers`, including a `Content-Security-Policy` that does not allow sending data to unknown origins. Allow only the analytics host you actually use. This backs up the "files never leave the browser" promise. See the Security section for the full list and the static-export caveat about inline scripts.
- Serve WASM and worker files from the same origin. `scripts/copy-pdfjs-assets.mjs` copies the pdf.js assets into the project so they are served from the site itself; keep it that way and do not load them from a CDN. If a library needs `SharedArrayBuffer`, it requires cross-origin isolation headers (`Cross-Origin-Opener-Policy` and `Cross-Origin-Embedder-Policy`); add them in `_headers` only if needed, and test that analytics and fonts still load.
- Keep each file under Cloudflare Pages' per-file size limit (25 MiB). Large WASM binaries may need to be loaded from a CDN or split.
- Build locally with `pnpm build` (never bare `next build`) and check the `out/` folder before pushing; `pnpm serve` previews it. Every tool route should produce its own `index.html` with its content and meta tags in it.
- Do not commit `out/` or `.next/`; add them to `.gitignore`.

## UI and design

Goal: **clean, fast, minimal and trustworthy.** Visitors arrive with one job (for example "merge these two PDFs") and should finish in under a minute. Favor clarity over decoration.

### UI stack

- **Tailwind CSS** for styling and **shadcn/ui** (Radix primitives) for components. shadcn components are copied into the repo, so there is no component library dependency to maintain, and Radix handles accessibility for dialogs, dropdowns, and tabs.
- **lucide-react** for icons.
- **`next/font`** to self-host one font for the site. **Exception:** the watermark and annotate tools offer more fonts for the text that visitors add to a PDF (watermarks, text annotations and typed signatures), listed in `components/watermark/fonts.ts`. They must use `preload: false`, so a font is downloaded only when a visitor chooses it, and must not be used for the site's own text. Do not load fonts or other assets from third-party CDNs (privacy and CSP).
- **dnd-kit** for drag-and-drop reordering of files and pages.
- Do not add another UI library, animation library, or icon set without asking.

### Tool page template

Every tool page (`/merge-pdf/`, `/split-pdf/`, ...) uses the same structure, built from shared components so new tools reuse it:

1. **Headline and one-line promise**, e.g. "Merge PDF files. Your files never leave your browser."
2. **The tool, above the fold:** a large drop zone with a "Select PDF files" button. No signup, no popups, no interstitials.
3. **Working state:** thumbnails of files or pages, drag to reorder, a remove button on each item, and one clear primary action button (e.g. "Merge PDFs").
4. **Progress and result:** a progress bar while the Web Worker runs, then a prominent "Download" button and a "Start over" link.
5. **Below the tool:** short how-to steps, an FAQ, and links to related tools. This is the prerendered text content that supports SEO.

### Trust signals

Privacy is the product's differentiator, so the UI should make it visible:

- A small "On-device" or lock badge near the drop zone with a short explanation.
- A "How it works" section showing that the file stays in the browser.
- A plain privacy page that lists exactly what analytics are collected.
- Never use wording that implies upload or cloud processing (avoid "uploading", "our servers", "processing in the cloud"). Use "Select", "Add files", or "Open".

### Visual style

- **Light theme first;** dark mode can come later, designed with tokens so it is easy to add.
- Neutral greys, plenty of white space, and **one accent color** used for primary actions and key states.
- Define colors, spacing, radius, and font sizes as Tailwind theme tokens or CSS variables. Do not hard-code one-off values in components.
- No stock illustrations, busy gradients, or heavy animation.
- Every tool has consistent empty, loading, error, and success states.
- Error messages say what happened and what to do next (e.g. "This PDF is password protected. Enter the password to continue.").

### Responsive and mobile

- Mobile-first layout. Many people merge PDFs from their phones.
- Large tap targets (at least 44x44 px) and no hover-only interactions.
- Heavy features (OCR, very large files) may recommend desktop with a gentle note, but must not break on mobile.

### Navigation

- Simple header: logo and an "All tools" link to the homepage tool grid (no dropdown), with tools grouped by task: **Organize** (merge, split, reorder), **Edit** (watermark, annotate, fill forms), **Convert / Extract** (extract text, OCR).
- Keep the homepage light: a grid of tool cards with a one-line description each.
- Out of scope for now: accounts, dashboards, a blog, and a custom design system.

### Accessibility

- Target **WCAG 2.1 AA**: sufficient color contrast, visible focus states, proper labels and alt text, semantic HTML (one `h1` per page, ordered headings).
- The drop zone must be keyboard-operable (a real file input behind it), and drag-and-drop reordering must have a keyboard alternative such as "Move up" / "Move down" buttons.
- Announce progress and results to screen readers (`aria-live` regions).
- Respect `prefers-reduced-motion`.

### Performance

- Lazy-load PDF libraries (`pdf-lib`, `pdfjs-dist`, `tesseract.js`) only on the tool pages that need them; keep landing and content pages light.
- Avoid layout shift: reserve space for thumbnails and images, and set explicit dimensions.
- Watch Core Web Vitals, since they influence search ranking.

## Security

The core promise is that files never leave the browser. The biggest threat is therefore **untrusted code running on the page** (XSS, a compromised dependency, or a hijacked third-party script), because it could read a user's PDF from memory and send it away. Treat every rule here as protecting that promise.

### Threat model

1. **Malicious script on the page:** XSS, a compromised npm package, or a third-party script.
2. **Malicious PDFs:** users open files from untrusted sources, and PDF parsers have had real vulnerabilities (for example the `pdfjs-dist` issue CVE-2024-4367, fixed in 4.2.67; verify against the advisory).
3. **Supply chain:** npm packages, WASM binaries, and the analytics script.
4. **Account takeover:** GitHub, Cloudflare, the domain registrar, and the analytics account effectively act as the server.

### Headers and CSP (`public/_headers`)

- Set a `Content-Security-Policy` with at least: `default-src 'self'`, `connect-src 'self'` plus only the analytics host actually in use, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`, and `frame-ancestors 'none'`.
- Workers and WASM need `worker-src 'self' blob:` and `script-src` to allow WASM compilation (`'wasm-unsafe-eval'`). Add only what is needed, and document why in a comment.
- **Static export caveat:** Next.js injects small inline scripts for hydration, and a static site cannot use per-request nonces. A strict `script-src` without `'unsafe-inline'` therefore needs a hash-based approach (or the framework's current support for it; check the docs for the installed version). Do not weaken the CSP with `'unsafe-inline'` or `'unsafe-eval'` to make an error go away; ask first.
- The `build` script runs `scripts/csp-hashes.mjs` after `next build`. Read it before changing the CSP or adding inline scripts, never remove it from `build`, and do not hand-edit anything it generates.
- Also set `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, and a restrictive `Permissions-Policy`.
- Add or change headers together with a check in the E2E tests that they are present on the built site.

### Code rules

- Never use `dangerouslySetInnerHTML`, `eval`, `new Function`, or `innerHTML` with dynamic content.
- Treat everything extracted from a PDF (metadata, form values, text, embedded file names) and every user-supplied file name as **untrusted**. Render it as plain text only.
- Do not run or enable JavaScript embedded in PDFs. When configuring `pdfjs-dist`, disable what is not needed (for example `isEvalSupported: false`).
- Do not use `postMessage` with a wildcard (`'*'`) origin, and validate messages between the page and Web Workers.
- Open external links with `rel="noopener noreferrer"`.

### Dependencies and supply chain

- Commit exactly one lockfile (`pnpm-lock.yaml`), install in CI with `pnpm install --frozen-lockfile`, and never mix package managers.
- Keep dependencies few and well-maintained. Check a new package's maintenance, download count, and install scripts before adding it, and justify it in the pull request.
- Enable Dependabot or Renovate, and run the package manager's audit command in CI. Keep `pdfjs-dist`, `pdf-lib`, and other PDF libraries up to date, and read their security advisories.
- Block or review dependency install scripts; allow them only when truly needed.
- **Self-host** libraries, fonts, and WASM files from the site's own origin. Do not load scripts from CDNs. The only external script allowed is the analytics script, ideally self-hosted too. If any external script is unavoidable, use Subresource Integrity (SRI).
- Pin versions of WASM binaries, and record where they came from.

### Data handling

- Never write file contents, file names, page text, or PDF passwords to `localStorage`, `sessionStorage`, IndexedDB, cookies, logs, error reports, or analytics. If a "resume later" feature is added, make it opt-in and easy to clear.
- Keep files in memory only for as long as needed, revoke Blob URLs (`URL.revokeObjectURL`) after download, and clear state on "Start over".
- Do not add third-party error trackers, session recorders, chat widgets, or ad scripts. They can capture page content and break the privacy promise.
- Passwords entered for encrypted PDFs stay in memory only and are never logged.

### Abuse and robustness

- Enforce file-size and page-count limits, and show a clear message when they are exceeded.
- Malformed or hostile PDFs must fail gracefully with an error message. They must never hang or crash the tab; run parsing in Web Workers and add timeouts where possible.

### Accounts and process

- Require 2FA (authenticator app or hardware key, not SMS) on GitHub, Cloudflare, the domain registrar, and the analytics account.
- Protect the main branch: no direct pushes, and require passing checks (lint, type-check, unit tests, E2E, privacy test, DCO sign-off, SonarQube Cloud Quality Gate) before merging.
- **Static analysis:** the `sonar` job in `.github/workflows/ci.yml` runs SonarQube Cloud (free "SonarQube for OSS" plan) with Vitest coverage; settings are in `sonar-project.properties`. The merge gate is the `SonarCloud Code Analysis` check posted by SonarQube Cloud's GitHub App, required in both rulesets and pinned to that App's `integration_id`. Do not add `sonar.qualitygate.wait` or make the `sonar` job the gate instead. Do not widen `sonar.coverage.exclusions` or switch to a weaker Quality Gate to get a PR through; fix the code or ask first. The `SONAR_TOKEN` secret goes only to the scan step, whose action stays pinned to a commit SHA. Fork PRs are skipped (no secrets); see `CONTRIBUTING.md`.
- **Every commit must be verified:** cryptographically signed (GPG, SSH, or S/MIME) with a key registered on the author's GitHub account, so GitHub shows it as "Verified". The `required_signatures` rule in `.github/rulesets/protect-main.json` and `protect-dev.json` enforces this, so unsigned commits cannot reach `main` or `dev`. Do not remove that rule.
- Never commit secrets, API keys, or tokens. Use Cloudflare environment variables for anything sensitive (there should be very little).
- Publish `/.well-known/security.txt` and a plain `/privacy` or `/security` page describing what is and is not collected, and how to report a vulnerability.

### Security checklist (before merging)

- [ ] No new network requests carry file data, and the privacy test passes
- [ ] CSP and other headers are unchanged or intentionally updated, and the header test passes
- [ ] No `dangerouslySetInnerHTML`, `eval`, or untrusted data rendered as HTML
- [ ] Any new dependency is justified, pinned by the lockfile, and has no unexpected install scripts
- [ ] No third-party scripts or CDN URLs added
- [ ] No file data, file names, or passwords stored or logged anywhere
- [ ] The SonarQube Cloud Quality Gate passes, and every new security hotspot was reviewed

## Licensing

The project is licensed under the **GNU Affero General Public License v3.0 only (`AGPL-3.0-only`)**. The full text is in `LICENSE`. Contribution terms are in `CONTRIBUTING.md`.

### Why AGPL-3.0

The code is open so that anyone can confirm that no files are uploaded. AGPL keeps it that way: anyone who modifies the code and runs it as a service must publish their changes under the same license, which prevents closed-source clones. The **name, logo, and domain are not covered by the code license** (see Trademarks below).

### Rules for agents and contributors

- Keep `LICENSE` and `CONTRIBUTING.md` at the repository root. `package.json` must keep `"license": "AGPL-3.0-only"` and `"private": true` (the latter prevents accidentally publishing the site to npm). Do not change the license or its text.
- **Dependency licenses must be AGPL-3.0 compatible.**
  - Allowed: MIT, ISC, BSD-2-Clause, BSD-3-Clause, Apache-2.0, 0BSD, Unlicense, CC0.
  - Allowed for fonts only: OFL-1.1 (SIL Open Font License). Add each font's notice to `public/licenses/fonts.txt`, and do not modify or rename the fonts.
  - Ask before adding: MPL-2.0, LGPL, or anything not listed.
  - Do not add: proprietary, non-commercial, "source-available", or unknown-license packages, and GPL-2.0-only.
- Because the project is AGPL, copyleft libraries such as Ghostscript or MuPDF are *license-compatible*, but still follow the dependency rules (justify them, check size and maintenance, and mention the license in the pull request). Prefer permissive libraries when they do the job.
- Check dependency licenses with `pnpm licenses:list`, and run a license check in CI that fails the build on a disallowed license.
- Keep a **Third-party licenses** page, generated from the dependency list, that preserves the copyright and license notices that MIT, BSD, and Apache-2.0 require. Update it when dependencies change.
- Do not copy code from other projects, Stack Overflow, or AI outputs without checking that its license allows it. Keep any required attribution.
- Use the SPDX identifier in new source files when headers are used: `// SPDX-License-Identifier: AGPL-3.0-only`.

### Source link and verifiability

- The site footer links to the public repository and shows the **commit hash** of the deployed build, so visitors can match the running site to the source.
- Deploy only from CI on the public repository. Do not deploy from local machines or from private branches.
- Do not publish production source maps that expose anything not in the public repo, and keep the privacy page and the "Check that your files stay on your device" page (`/verify/`: how to check the Network tab) up to date.

### Contributions

- **Every commit must include a `Signed-off-by:` line** under the Developer Certificate of Origin (`git commit -s`), and its email must match the commit author. The `dco` job in `.github/workflows/ci.yml` checks every commit in a pull request and is a required status check in both rulesets, so commits without a sign-off cannot reach `main` or `dev`. The only exemptions are commits GitHub itself creates without a sign-off: merge commits from the "Merge pull request" button and Dependabot commits. Do not remove or loosen that check. Contributors also grant the maintainer the right to relicense their contribution, which allows dual licensing (see `CONTRIBUTING.md`). Do not merge contributions that lack a sign-off.
- Agents must never add `Signed-off-by` lines. A human reviews the diff and commits with `git commit -s` under their own identity.
- Every commit must also be cryptographically signed so GitHub marks it "Verified" (see Accounts and process). The sign-off (`-s`) and the signature (`-S`, or `commit.gpgsign = true`) are separate things, and both are required. Agents must never sign commits with someone else's key or turn signing off (`--no-gpg-sign`, `-c commit.gpgsign=false`).

### Trademarks

The project's name, logo, and domain are not licensed under AGPL. Do not copy them into forks, templates, or examples, and keep the README note that forks must use a different name and logo.

### Pro features and monetization

The code is public, so any client-side license check can be removed by anyone. Do not rely on client-side checks as the only protection for paid features. Discuss monetization changes before building them (options include a commercial license for businesses, support, a desktop or offline app, and sponsorship).

## Suggested structure

```text
LICENSE
CONTRIBUTING.md
AGENTS.md
CLAUDE.md
app/
  (tools)/
    merge-pdf/page.tsx
    split-pdf/page.tsx
  layout.tsx
  page.tsx
components/        # UI and tool components ('use client')
lib/pdf/           # pure PDF logic (merge, split, extract, ...)
workers/           # Web Worker entry points
scripts/           # build helpers run by `pnpm build` and `pnpm serve`
public/
```

## MVP scope

Start with **merge** and **split**: drag-and-drop upload, page thumbnails, reorder, download. Then add compress and watermark, and layer in form-fill and OCR later. Do not build features beyond the current milestone without asking.

## Testing

Two layers: fast unit tests for the PDF logic, and browser-based integration (end-to-end) tests for the real user flows and the privacy guarantee.

### Tools

- **Unit tests:** Vitest (TypeScript, fast, works with `pdf-lib` in the Node environment).
- **Integration / E2E tests:** Playwright, run against the **built static site** (`out/`), not the dev server, so tests match what Cloudflare Pages serves.
- Scripts in `package.json`: `pnpm test` (unit, runs once), `pnpm test:watch`, `pnpm test:e2e` (Playwright), and `pnpm test:all` (both). Build first (`pnpm build`) and use `pnpm serve` when testing the static output.

### Unit tests (`lib/pdf/`)

- Every function in `lib/pdf/` (merge, split, reorder, watermark, form-fill, extract) needs unit tests. Keep this logic free of React and DOM code so it can be tested in Node.
- **Generate fixture PDFs in code** with `pdf-lib` (for example a helper that creates an N-page PDF with a known text on each page) instead of committing large binary files. Commit only small fixtures that cover special cases: encrypted, form-containing, rotated pages, non-Latin text, and a corrupted file.
- Assert on results by re-loading the output with `pdf-lib`: page count, page order, page sizes, and form field values.
- Cover edge cases: empty input, a single file, very large page counts, invalid page ranges (`0`, negative, past the end, reversed), duplicate page numbers, password-protected files, and corrupted files (must fail with a clear error, never hang or crash).
- `pdfjs-dist` needs a browser-like environment; test rendering and text extraction in Playwright, or use its legacy build in Node only if it is stable.
- Test the pure helpers too: page-range parsing, file-size formatting, and analytics event builders (check that they never include file names or content).

### Integration / E2E tests (Playwright)

For each tool page (`/merge-pdf/`, `/split-pdf/`, ...), test the full flow in a real browser:

1. Upload via the file input (`setInputFiles`) and via drag-and-drop where supported.
2. Run the operation and wait for the download.
3. Read the downloaded file and verify it (for example page count, order) using `pdf-lib` in the test.
4. Check error states: wrong file type, corrupted PDF, oversized file, and cancelling mid-operation.
5. Check the UI stays responsive while processing (Web Worker is used) and the progress indicator appears.

Also test at page level:

- Every tool route loads, has a unique `<title>` and meta description, and its prerendered HTML contains the main heading and text content (fetch the HTML without running JavaScript to confirm).
- No console errors on load, and WASM and worker files load from the same origin.
- Run on **Chromium, Firefox, and WebKit** (WebKit stands in for Safari, where WASM memory limits are stricter), and include at least one mobile viewport.

### Privacy test (required)

This protects the core promise that files never leave the browser. In the Playwright suite, for every tool flow:

- Record all network requests made during the run (`page.on('request')`).
- **Fail the test** if any request carries PDF data: a request body containing `%PDF`, any POST/PUT with a file-like payload, or a request to an origin that is not the site itself or the configured analytics host.
- If analytics events are sent, assert that their payloads contain only event names and harmless values (tool used, file count, success or failure), never file names or content.

A change that breaks the privacy test must not be merged.

### Practices

- Write or update tests in the same change as the feature or fix. A bug fix starts with a failing test that reproduces it.
- Keep tests deterministic: no real network calls, no dependence on the current date, no sleeps (use Playwright's auto-waiting and explicit conditions).
- Run unit tests on every commit and the full E2E suite in CI on every pull request (a GitHub Actions workflow is enough). Run it against the output of `next build`.
- Do not skip, delete, or loosen a failing test to get a green build; fix the cause or ask first.

## Code style

- TypeScript strict mode; avoid `any`.
- Small, focused components and functions.
- Prefer existing, well-maintained libraries over custom implementations of the PDF spec.
- Accessible UI: keyboard-operable controls, labels, sensible contrast.
- Add or update tests for any new PDF logic in `lib/pdf/` (see the Testing section).

## Before finishing a task

- Run `pnpm lint`, `pnpm typecheck`, `pnpm test`, and `pnpm test:e2e`, and confirm `pnpm build` still succeeds with static export.
- Confirm no network request carries file data (check the browser Network tab for the tool you changed).
- Go through the security checklist in the Security section.
- For UI changes, check the keyboard flow, the mobile viewport, and that the page follows the tool page template.
- Keep dependencies minimal; justify any new one.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->