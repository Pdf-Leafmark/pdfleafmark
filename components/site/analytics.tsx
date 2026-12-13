// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Loads the self-hosted Umami tracker (public/analytics/umami.js) when a website ID was set at
 * build time. Without NEXT_PUBLIC_UMAMI_WEBSITE_ID (local, CI and fork builds) nothing is
 * rendered and no analytics run.
 *
 * The website ID is not a secret: it is visible in the page and only allows sending events.
 * Events go to gateway.umami.is, the only extra host in the CSP's connect-src.
 */
const WEBSITE_ID = process.env.NEXT_PUBLIC_UMAMI_WEBSITE_ID?.trim();

// Fail the build on a mistyped ID instead of shipping a tracker that silently records nothing.
if (WEBSITE_ID && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(WEBSITE_ID)) {
  throw new Error("NEXT_PUBLIC_UMAMI_WEBSITE_ID must be an Umami website ID (a UUID).");
}

export const ANALYTICS_HOST = "https://gateway.umami.is";

export function Analytics() {
  if (!WEBSITE_ID) return null;
  return (
    <script
      defer
      src="/analytics/umami.js"
      data-website-id={WEBSITE_ID}
      data-host-url={ANALYTICS_HOST}
      // Visitors with Do Not Track on are not counted.
      data-do-not-track="true"
      // Page URLs are sent without query string or hash.
      data-exclude-search="true"
      data-exclude-hash="true"
    />
  );
}
