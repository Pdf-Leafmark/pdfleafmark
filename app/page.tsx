import { ToolCard } from "@/components/site/tool-card";
import { TrustBadge } from "@/components/site/trust-badge";
import { TOOL_GROUPS, toolsByGroup } from "@/lib/tools";

export default function HomePage() {
  const groups = TOOL_GROUPS.map((group) => ({
    group,
    tools: toolsByGroup(group),
  })).filter(({ tools }) => tools.length > 0);

  return (
    <div className="mx-auto max-w-5xl px-4 py-12 sm:py-16">
      <section>
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
          PDF tools that never send your files anywhere
        </h1>
        <p className="mt-4 text-lg text-muted-foreground">
          Merge, split and edit PDFs right in your browser. No sign-up and no waiting for files to transfer, and your documents stay on your device.
        </p>
        <div className="mt-6">
          <TrustBadge />
        </div>
      </section>

      <section id="tools" aria-labelledby="tools-heading" className="mt-12">
        <h2 id="tools-heading" className="text-xl font-semibold">
          All tools
        </h2>
        {groups.map(({ group, tools }) => (
          <div key={group} className="mt-6">
            <h3 className="text-sm font-medium tracking-wide text-muted-foreground uppercase">
              {group}
            </h3>
            <ul className="mt-3 grid auto-rows-fr gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {tools.map((tool) => (
                <li key={tool.slug}>
                  <ToolCard tool={tool} />
                </li>
              ))}
            </ul>
          </div>
        ))}
      </section>

      <section aria-labelledby="how-heading" className="mt-16">
        <h2 id="how-heading" className="text-xl font-semibold">
          How it works
        </h2>
        <p className="mt-3 text-muted-foreground">
          When you open a PDF here, your browser reads it straight from your device. All the work happens in your browser tab, and the result is saved back to your device. The file is
          never sent to us or to anyone else, so it works even if you go offline after the page loads.
        </p>
      </section>
    </div>
  );
}
