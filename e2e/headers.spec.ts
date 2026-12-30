import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { ROUTES } from "./routes";

// The test server applies out/_headers exactly like Cloudflare Pages, so these are the deployed headers.

test("out/_headers has no unfilled placeholders", () => {
  const text = readFileSync("out/_headers", "utf8");
  const nonComment = text.split("\n").filter((l) => !l.trimStart().startsWith("#")).join("\n");
  expect(nonComment).not.toContain("{{");
});

for (const path of [...ROUTES.map((r) => r.path), "/does-not-exist/"]) {
  test(`security headers on ${path}`, async ({ request }) => {
    const headers = (await request.get(path)).headers();
    const csp = headers["content-security-policy"];
    expect(csp, "exactly one CSP (no joined duplicates)").toBeTruthy();
    expect(csp).not.toContain(", default-src");

    for (const directive of [
      "default-src 'self'",
      // Exactly this list: the analytics endpoint is the only other host that may receive requests.
      "connect-src 'self' https://gateway.umami.is;",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
      "worker-src 'self' blob:",
    ]) {
      expect(csp).toContain(directive);
    }
    expect(csp).toMatch(/script-src 'self' 'wasm-unsafe-eval'( 'sha256-[A-Za-z0-9+/=]+')+;/);
    expect(csp).not.toContain("'unsafe-inline'");
    expect(csp).not.toContain("'unsafe-eval'");

    expect(headers["x-content-type-options"]).toBe("nosniff");
    expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
    expect(headers["permissions-policy"]).toContain("camera=()");
  });
}

test("libraries and OCR models are kept by the browser and keep the security headers", async ({ request }) => {
  const response = await request.get("/vendor/tesseract-7.0.0/lang/eng.traineddata.gz");
  expect(response.status()).toBe(200);
  expect(response.headers()["cache-control"]).toBe("public, max-age=86400");
  expect(response.headers()["content-security-policy"]).toContain("connect-src 'self' https://gateway.umami.is;");
});

test("a route without its trailing slash redirects to the canonical path", async ({ request }) => {
  const response = await request.get("/privacy", { maxRedirects: 0 });
  expect(response.status()).toBe(308);
  expect(response.headers()["location"]).toBe("/privacy/");
});

test("a crafted path cannot redirect to another site", async ({ request, baseURL }) => {
  // Absolute URL, so that "//x" stays part of the path instead of being read as a host.
  const response = await request.get(`${baseURL}//x//evil.com/%2e%2e%2fprivacy`, { maxRedirects: 0 });
  expect(response.headers()["location"]).toBeUndefined();
});
