import { expect, test } from "@playwright/test";
import { ANALYTICS_ORIGIN, findLeaks, guardNetwork } from "./network-guard";
import { ROUTES } from "./routes";

test.describe("privacy: no request could carry file data", () => {
  for (const route of ROUTES) {
    test(`${route.path} makes only same-origin requests`, async ({ page, baseURL }) => {
      const guard = guardNetwork(page, new URL(baseURL!).origin);
      await page.goto(route.path);
      await page.waitForLoadState("networkidle");
      expect(guard.requests.length).toBeGreaterThan(0);
      expect(guard.leaks()).toEqual([]);
    });
  }
});

test.describe("privacy harness self-check", () => {
  const site = "http://127.0.0.1:4173";

  test("flags other origins, PDF bodies and uploads", () => {
    const leaks = findLeaks(
      [
        { url: `${site}/_next/static/a.js`, method: "GET", body: null },
        { url: "data:image/png;base64,AAAA", method: "GET", body: null },
        { url: "https://evil.example/collect", method: "GET", body: null },
        { url: `${site}/x`, method: "POST", body: Buffer.from("%PDF-1.7 ...") },
      ],
      site,
    );
    expect(leaks).toHaveLength(3);
    expect(leaks[0]).toContain("evil.example");
    expect(leaks.join("\n")).toContain("PDF data");
  });

  test("flags document text in a request body or URL", () => {
    const secrets = ["Secret line"];
    const leaks = findLeaks(
      [
        { url: `${site}/a?q=Secret%20line`, method: "GET", body: null },
        { url: `${ANALYTICS_ORIGIN}/api/send`, method: "POST", body: Buffer.from('{"type":"event","payload":{"title":"Secret line"}}') },
        { url: `${site}/b`, method: "GET", body: null },
      ],
      site,
      secrets,
    );
    expect(leaks).toHaveLength(2);
    expect(leaks.join("\n")).toContain("document text");
  });

  test("allows harmless analytics events and flags anything else", () => {
    const send = `${ANALYTICS_ORIGIN}/api/send`;
    const body = (value: unknown) => Buffer.from(JSON.stringify(value));
    const page = {
      website: "00000000-0000-0000-0000-000000000000",
      url: `${site}/merge-pdf/`,
      title: "Merge PDF",
    };

    const good = findLeaks(
      [
        { url: send, method: "POST", body: body({ type: "event", payload: page }) },
        {
          url: send,
          method: "POST",
          body: body({
            type: "event",
            payload: { ...page, name: "merge-pdf-completed", data: { tool: "merge-pdf", files: "2", pages: "1-10" } },
          }),
        },
      ],
      site,
    );
    expect(good).toEqual([]);

    const bad = findLeaks(
      [
        { url: send, method: "POST", body: body({ type: "event", payload: { ...page, name: "x", data: { file: "a.pdf" } } }) },
        { url: send, method: "POST", body: body({ type: "event", payload: { ...page, name: "x", data: { tool: "a.pdf" } } }) },
        { url: send, method: "POST", body: body({ type: "error", payload: { ...page, message: "a.pdf is damaged" } }) },
        { url: send, method: "POST", body: body({ type: "event", payload: { ...page, url: `${page.url}?name=a.pdf` } }) },
      ],
      site,
    );
    expect(bad).toHaveLength(4);
  });
});
