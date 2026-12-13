import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { Logo } from "@/components/site/logo";
import { SITE_NAME } from "@/lib/site";

export function Header() {
  return (
    <header className="border-b">
      <div className="mx-auto flex h-16 max-w-5xl items-center justify-between px-4">
        <Link
          href="/"
          className="flex min-h-11 items-center gap-2 rounded-md font-semibold focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
        >
          <Logo className="size-7" />
          {SITE_NAME}
        </Link>
        <nav aria-label="Main">
          <Link href="/#tools" className={buttonVariants({ variant: "ghost", className: "min-h-11" })}>
            All tools
          </Link>
        </nav>
      </div>
    </header>
  );
}
