import type { ReactNode } from "react";
import { ToolCard } from "@/components/site/tool-card";
import { TrustBadge } from "@/components/site/trust-badge";
import { TOOLS } from "@/lib/tools";

export interface HowToStep {
  title: string;
  text: string;
}

export interface Faq {
  question: string;
  answer: string;
}

interface ToolPageProps {
  /** The page's only h1, e.g. "Merge PDF files". */
  title: string;
  /** One-line promise shown under the title. */
  promise: string;
  /** The client-side tool itself. */
  children: ReactNode;
  steps: readonly HowToStep[];
  faqs: readonly Faq[];
  /** Slugs of related tools to link to at the bottom. */
  related: readonly string[];
  /** Keyword-rich headings, e.g. "How to merge PDF files" (better for search than generic ones). */
  howToHeading: string;
  faqHeading: string;
}

/**
 * Shared template for every tool page (AGENTS.md > Tool page template).
 * Everything here is prerendered at build time; only `children` runs on the client.
 */
export function ToolPage({ title, promise, children, steps, faqs, related, howToHeading, faqHeading }: ToolPageProps) {
  const relatedTools = related
    .map((slug) => TOOLS.find((tool) => tool.slug === slug))
    .filter((tool) => tool !== undefined);

  return (
    <div className="mx-auto max-w-5xl px-4 py-10 sm:py-14">
      <section className="text-center">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">{title}</h1>
        <p className="mt-3 text-lg text-muted-foreground">{promise}</p>
        <div className="mt-5">
          <TrustBadge />
        </div>
      </section>

      <section aria-label="Tool" className="mt-8">
        {children}
      </section>

      <section aria-labelledby="how-to-heading" className="mt-16">
        <h2 id="how-to-heading" className="text-xl font-semibold">
          {howToHeading}
        </h2>
        <ol className="mt-4 grid gap-4 sm:grid-cols-3">
          {steps.map((step, i) => (
            <li key={step.title} className="rounded-lg border bg-card p-5">
              <span
                className="flex size-8 items-center justify-center rounded-full bg-secondary text-sm font-semibold"
                aria-hidden="true"
              >
                {i + 1}
              </span>
              <h3 className="mt-3 font-semibold">{step.title}</h3>
              <p className="mt-1 text-sm text-muted-foreground">{step.text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="faq-heading" className="mt-16">
        <h2 id="faq-heading" className="text-xl font-semibold">
          {faqHeading}
        </h2>
        {/* Native <details> works without JavaScript and is keyboard accessible. */}
        <div className="mt-4 divide-y rounded-lg border">
          {faqs.map((faq) => (
            <details key={faq.question} className="group px-5">
              <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 py-3 font-medium focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none [&::-webkit-details-marker]:hidden">
                {faq.question}
                <span aria-hidden="true" className="text-xl text-muted-foreground group-open:rotate-45 transition-transform">
                  +
                </span>
              </summary>
              <p className="pb-4 text-muted-foreground">{faq.answer}</p>
            </details>
          ))}
        </div>
      </section>

      {relatedTools.length > 0 && (
        <section aria-labelledby="related-heading" className="mt-16">
          <h2 id="related-heading" className="text-xl font-semibold">
            Related tools
          </h2>
          <ul className="mt-4 grid auto-rows-fr gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {relatedTools.map((tool) => (
              <li key={tool.slug}>
                <ToolCard tool={tool} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
