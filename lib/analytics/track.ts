// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Sends analytics events to the provider. This is the only file that knows the provider
 * (Umami Cloud, via the self-hosted tracker in public/analytics/umami.js).
 *
 * To switch to Plausible, change sendEvent() to call
 * `window.plausible?.(event.name, { props: event.data })` and swap the script tag in
 * components/site/analytics.tsx.
 *
 * Does nothing when the tracker is not on the page: no website ID at build time, the tracker
 * was blocked, or it has not loaded yet. Do Not Track is handled by the tracker itself.
 */
import { toolEvent, type ToolAction, type ToolEvent, type ToolEventCounts, type ToolSlug } from "./events";

interface UmamiTracker {
  track: (name: string, data?: object) => unknown;
}

declare global {
  interface Window {
    umami?: UmamiTracker;
  }
}

function sendEvent(event: ToolEvent): void {
  if (typeof window === "undefined") return;
  try {
    window.umami?.track(event.name, { ...event.data });
  } catch {
    // Analytics must never break a tool.
  }
}

export function trackToolEvent(tool: ToolSlug, action: ToolAction, counts?: ToolEventCounts): void {
  sendEvent(toolEvent(tool, action, counts));
}
