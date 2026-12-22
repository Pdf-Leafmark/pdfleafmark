import type { ReactNode } from "react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

/**
 * A short visible hint for an icon-only button, on hover and keyboard focus. The button keeps its
 * own aria-label as its accessible name; the tooltip is extra help for sighted users.
 * Needs a TooltipProvider around it.
 */
export function IconTip({ text, children }: { text: string; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent>{text}</TooltipContent>
    </Tooltip>
  );
}
