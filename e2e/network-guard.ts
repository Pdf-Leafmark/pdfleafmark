import type { Page, Request } from "@playwright/test";
import {
  ANNOTATION_KINDS,
  COMPRESS_LEVELS,
  EVENT_DATA_KEYS,
  FAILURE_REASONS,
  FILE_COUNT_BUCKETS,
  MARK_KINDS,
  PAGE_COUNT_BUCKETS,
  TRACKED_TOOLS,
} from "../lib/analytics/events";

/**
 * Privacy harness (AGENTS.md > Testing > Privacy test). Record every request a page makes,
 * then check none of them could carry file data. Tool-flow tests must use this too.
 */

/** Umami Cloud's event endpoint. Must match connect-src in public/_headers. */
export const ANALYTICS_ORIGIN = "https://gateway.umami.is";

/** Origins besides the site itself that may receive requests. */
export const ALLOWED_EXTRA_ORIGINS: readonly string[] = [ANALYTICS_ORIGIN];

/** Fields the Umami tracker sends with every pageview or event (public/analytics/README.md). */
const ANALYTICS_PAYLOAD_KEYS = new Set([
  "website", "screen", "language", "title", "hostname", "url", "referrer", "tag", "id", "salt", "name", "data",
]);
const ANALYTICS_DATA_VALUES = new Set<string>([
  ...TRACKED_TOOLS, ...FILE_COUNT_BUCKETS, ...PAGE_COUNT_BUCKETS, ...MARK_KINDS, ...ANNOTATION_KINDS, ...COMPRESS_LEVELS, ...FAILURE_REASONS,
]);

/** Returns why an analytics request body is not allowed, or null if it only has harmless values. */
export function analyticsBodyProblem(body: Buffer | null): string | null {
  if (!body) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(body.toString("utf8"));
  } catch {
    return "body is not JSON";
  }
  const { type, payload } = (parsed ?? {}) as { type?: unknown; payload?: Record<string, unknown> };
  // Pageviews and events only: no error reports (messages can hold file names), no identify, no Web Vitals.
  if (type !== "event") return `type "${String(type)}" is not allowed`;
  if (typeof payload !== "object" || payload === null) return "no payload";
  for (const key of Object.keys(payload)) {
    if (!ANALYTICS_PAYLOAD_KEYS.has(key)) return `unexpected payload field "${key}"`;
  }
  if (typeof payload.url === "string") {
    const url = new URL(payload.url, "https://site.invalid");
    if (url.search || url.hash) return "page URL includes a query string or hash";
  }
  if (payload.data !== undefined) {
    if (typeof payload.data !== "object" || payload.data === null) return "event data is not an object";
    for (const [key, value] of Object.entries(payload.data)) {
      if (!(EVENT_DATA_KEYS as readonly string[]).includes(key)) return `unexpected event data field "${key}"`;
      // Only "kinds" can hold several values.
      const parts = typeof value === "string" ? (key === "kinds" ? value.split(",") : [value]) : [];
      if (parts.length === 0 || !parts.every((part) => ANALYTICS_DATA_VALUES.has(part))) {
        return `event data "${key}" has a value outside the allowed list`;
      }
    }
  }
  return null;
}

export interface RecordedRequest {
  url: string;
  method: string;
  body: Buffer | null;
}

/**
 * Returns a description of every request that breaks the privacy rules. Pure, so it can be tested
 * directly. `secrets` are strings from the test's document (text, file name) that no request may
 * carry, in its URL or its body.
 */
export function findLeaks(
  requests: readonly RecordedRequest[],
  siteOrigin: string,
  secrets: readonly string[] = [],
): string[] {
  const allowed = new Set([siteOrigin, ...ALLOWED_EXTRA_ORIGINS]);
  const leaks: string[] = [];
  for (const { url, method, body } of requests) {
    const { protocol, origin } = new URL(url);
    if (protocol === "data:" || protocol === "blob:") continue; // stay in the browser
    if (!allowed.has(origin)) leaks.push(`${method} ${url}: request to an origin that is not allowed`);
    if (origin === ANALYTICS_ORIGIN) {
      const problem = analyticsBodyProblem(body);
      if (problem) leaks.push(`${method} ${url}: analytics ${problem}`);
    }
    for (const secret of secrets) {
      if (body?.includes(secret) || url.includes(secret) || url.includes(encodeURIComponent(secret))) {
        leaks.push(`${method} ${url}: request contains document text or a file name`);
      }
    }
    if (body?.includes("%PDF")) leaks.push(`${method} ${url}: request body contains PDF data`);
    if (["POST", "PUT", "PATCH"].includes(method) && body && body.length > 0 && origin === siteOrigin) {
      leaks.push(`${method} ${url}: the static site should never receive request bodies`);
    }
  }
  return leaks;
}

/** Starts recording requests on a page. Call `leaks()` at the end of the test. */
export function guardNetwork(page: Page, siteOrigin: string) {
  const requests: RecordedRequest[] = [];
  page.on("request", (req: Request) => {
    requests.push({ url: req.url(), method: req.method(), body: req.postDataBuffer() });
  });
  return { requests, leaks: (secrets?: readonly string[]) => findLeaks(requests, siteOrigin, secrets) };
}
