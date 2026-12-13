import Link from "next/link";
import { COMMIT_SHA, GITHUB_URL, commitUrl } from "@/lib/site";

const linkClass = "inline-flex min-h-11 items-center underline underline-offset-4 hover:text-foreground";

export function Footer() {
  return (
    <footer className="mt-auto border-t">
      <div className="mx-auto flex max-w-5xl px-4 py-6 text-sm text-muted-foreground">
        <nav aria-label="Footer" className="flex flex-wrap gap-x-6">
          <Link href="/privacy/" className={linkClass}>
            Privacy
          </Link>
          <Link href="/verify/" className={linkClass}>
            Check your files stay local
          </Link>
          <a href={GITHUB_URL} target="_blank" rel="noopener noreferrer" className={linkClass}>
            GitHub
          </a>
          {COMMIT_SHA ? (
            <a
              href={commitUrl(COMMIT_SHA)}
              target="_blank"
              rel="noopener noreferrer"
              className={linkClass}
              title="The source code commit this site was built from"
            >
              Build <span className="ml-1 font-mono">{COMMIT_SHA.slice(0, 7)}</span>
            </a>
          ) : (
            <span className="inline-flex min-h-11 items-center">Development build</span>
          )}
        </nav>
      </div>
    </footer>
  );
}
