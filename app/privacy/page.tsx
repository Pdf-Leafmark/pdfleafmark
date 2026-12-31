import type { Metadata } from "next";
import Link from "next/link";
import { SITE_NAME } from "@/lib/site";

export const metadata: Metadata = {
  title: "Privacy",
  description: `What ${SITE_NAME} collects (almost nothing) and why your PDF files never leave your device.`,
};

export default function PrivacyPage() {
  return (
    <div className="mx-auto max-w-5xl px-4 py-12 sm:py-16">
      <article>
        <h1 className="text-3xl font-semibold tracking-tight">Privacy</h1>

        <h2 className="mt-8 text-xl font-semibold">Your files</h2>
        <p className="mt-3 text-muted-foreground">
          Every tool on {SITE_NAME} runs inside your browser. The PDFs you open are never sent to a
          server, including ours. We cannot see their names, contents or metadata. You can{" "}
          <Link className="underline underline-offset-4" href="/verify/">
            check this yourself
          </Link>
          .
        </p>

        <h2 className="mt-8 text-xl font-semibold">Analytics</h2>
        <p className="mt-3 text-muted-foreground">
          We use{" "}
          <a className="underline underline-offset-4" href="https://umami.is/privacy" target="_blank" rel="noopener noreferrer">
            Umami Cloud
          </a>
          , a cookieless analytics service, to learn how many people visit and which tools are useful. The
          tracking script is served from our own site, so no third-party code runs on the page. If your
          browser sends a Do Not Track signal, nothing is recorded.
        </p>
        <p className="mt-3 text-muted-foreground">For each page you visit, Umami receives:</p>
        <ul className="mt-2 list-disc space-y-1 pl-6 text-muted-foreground">
          <li>the page address without any query string, and the page title</li>
          <li>the page or site you came from (the referrer)</li>
          <li>your browser, operating system, device type, screen size and language</li>
          <li>
            your country, region and city, which Umami works out from your IP address. Umami does not
            store the IP address.
          </li>
        </ul>
        <p className="mt-3 text-muted-foreground">When you use a tool, Umami also receives events such as:</p>
        <ul className="mt-2 list-disc space-y-1 pl-6 text-muted-foreground">
          <li>which tool you used, for example Merge PDF</li>
          <li>whether it was started, finished, failed, cancelled, copied or downloaded</li>
          <li>
            a rough number of files (1, 2, 3-5, 6-10 or 11+) and pages (1-10, 11-50, 51-200 or 201+)
          </li>
          <li>for Add watermark, whether the watermark was text or an image, never which text or image</li>
          <li>
            for Annotate PDF, which types of annotation were added (such as highlight, note or signature), never what they
            say, how they look, where they are or how many there are
          </li>
          <li>
            for Compress PDF, which level was chosen (for example Recommended), never your own settings, the size limit or
            how large the files are
          </li>
          <li>
            for Images to PDF, that your browser could not open HEIC photos, and roughly how many, never which ones
          </li>
          <li>
            if it failed, the kind of problem (for example &quot;password protected&quot;, &quot;wrong
            password&quot;, &quot;out of memory&quot;, &quot;no text found&quot;, &quot;no form
            fields&quot; or &quot;can&apos;t be made smaller&quot;)
          </li>
        </ul>
        <p className="mt-3 text-muted-foreground">
          Analytics never include passwords, file names, file sizes, page text, metadata or anything else from your
          documents. Umami keeps this data for 6 months.
        </p>

        <h2 className="mt-8 text-xl font-semibold">Cookies and storage</h2>
        <p className="mt-3 text-muted-foreground">
          We set no cookies. We do not store your files or their names in your browser&apos;s storage.
        </p>

        <h2 className="mt-8 text-xl font-semibold">Reporting a security issue</h2>
        <p className="mt-3 text-muted-foreground">
          See <a className="underline underline-offset-4" href="/.well-known/security.txt">security.txt</a>{" "}
          for how to report a vulnerability.
        </p>
      </article>
    </div>
  );
}
