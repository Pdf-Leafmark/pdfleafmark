import Link from "next/link";
import { type Tool, toolHref } from "@/lib/tools";

const cardClass = "flex h-full flex-col rounded-lg border bg-card p-5 text-card-foreground";

export function ToolCard({ tool }: { tool: Tool }) {
  const body = (
    <>
      <h3 className="font-semibold">{tool.name}</h3>
      {/* min-h-10 = two lines of text-sm, so one-line descriptions take the same space. */}
      <p className="mt-1 min-h-10 text-sm text-muted-foreground">{tool.description}</p>
      {!tool.available && (
        <p className="mt-auto pt-3 text-xs font-medium text-muted-foreground">Coming soon</p>
      )}
    </>
  );

  if (!tool.available) {
    return <div className={cardClass}>{body}</div>;
  }

  return (
    <Link
      href={toolHref(tool)}
      className={`${cardClass} transition-colors hover:border-primary focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none`}
    >
      {body}
    </Link>
  );
}
