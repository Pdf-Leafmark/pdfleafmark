import { cn } from "@/lib/utils";

/**
 * The PDF Leafmark mark: a page whose folded corner is a leaf, on a green tile.
 * Uses the theme-independent --brand tokens so it looks the same in light and dark mode.
 * Keep the shapes in sync with app/icon.svg (the favicon).
 */
export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" focusable="false" className={cn("shrink-0", className)}>
      <rect width="32" height="32" rx="7" className="fill-brand" />
      <path
        d="M8.5 5H17l8 8v12.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 7 25.5v-19A1.5 1.5 0 0 1 8.5 5Z"
        className="fill-white"
      />
      <rect x="10" y="16" width="11" height="2.5" rx="1.25" className="fill-brand" />
      <rect x="10" y="21" width="7" height="2.5" rx="1.25" className="fill-brand" />
      <path
        d="M17 13Q17 5 27.5 2.5Q25 13 17 13Z"
        strokeWidth="1.25"
        strokeLinejoin="round"
        className="fill-brand-leaf stroke-brand"
      />
      <path d="M17.75 12.25L23.5 6.5" strokeWidth="1.25" strokeLinecap="round" className="stroke-brand" />
    </svg>
  );
}
