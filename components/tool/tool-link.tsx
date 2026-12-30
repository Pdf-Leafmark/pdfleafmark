import type { ReactNode } from "react";
import { TOOLS, toolHref } from "@/lib/tools";

/** A link to another tool inside a message. Opens a new tab, so the file chosen here stays open. */
export function ToolLink({ slug, children }: { slug: string; children: ReactNode }) {
  return (
    <a
      href={toolHref(TOOLS.find((tool) => tool.slug === slug)!)}
      target="_blank"
      rel="noopener"
      className="rounded-sm font-medium text-primary underline underline-offset-4 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
    >
      {children}
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}
