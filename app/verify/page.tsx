import type { Metadata } from "next";
import Link from "next/link";
import { GITHUB_URL, SITE_NAME } from "@/lib/site";

export const metadata: Metadata = {
  title: "Check that your files stay on your device",
  description: `Check with your browser's own tools that ${SITE_NAME} never sends your PDF files anywhere.`,
};

const linkClass = "underline underline-offset-4";

export default function VerifyPage() {
  return (
    <div className="mx-auto max-w-5xl px-4 py-12 sm:py-16">
      <article>
        <h1 className="text-3xl font-semibold tracking-tight">Check that your files stay on your device</h1>
        <p className="mt-3 text-muted-foreground">
          You do not have to take our word for it that your files stay on your device. Every browser
          can show you exactly what a page sends over the network.
        </p>

        <h2 className="mt-8 text-xl font-semibold">Watch the network</h2>
        <ol className="mt-3 list-decimal space-y-2 pl-6 text-muted-foreground">
          <li>
            Open your browser&apos;s developer tools (F12, or Ctrl+Shift+I on Windows and Linux,
            Cmd+Option+I on a Mac) and select the <strong>Network</strong> tab.
          </li>
          <li>Open a tool, for example Merge PDF, and select your files.</li>
          <li>Run the tool and download the result.</li>
          <li>
            Look through the requests. You will see the site&apos;s own files (pages, scripts, fonts)
            and, if analytics are enabled, small events that only say which tool was used. None of them
            contains your file, its name or its contents.
          </li>
        </ol>

        <h2 className="mt-8 text-xl font-semibold">Go offline</h2>
        <p className="mt-3 text-muted-foreground">
          Open a tool page, then turn off your internet connection (or choose &quot;Offline&quot; in
          the Network tab). Select your files and run the tool. It keeps working, because everything
          happens in your browser. The one exception is OCR PDF, which first downloads its text reader and
          the languages you choose from this site. Run it once while you are online, then try it again offline
          without reloading the page.
        </p>

        <h2 className="mt-8 text-xl font-semibold">Read the source</h2>
        <p className="mt-3 text-muted-foreground">
          The full source code is public on{" "}
          <a className={linkClass} href={GITHUB_URL} target="_blank" rel="noopener noreferrer">
            GitHub
          </a>
          . The footer of every page shows the commit the site was built from, so you can match what
          is running to the exact code. An automated test checks every tool and fails the build if
          any request carries PDF data.
        </p>

        <p className="mt-8 text-muted-foreground">
          The <Link className={linkClass} href="/privacy/">privacy page</Link> lists exactly what
          analytics are collected.
        </p>
      </article>
    </div>
  );
}
