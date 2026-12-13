import { expect, test } from "@playwright/test";
import { ROUTES } from "./routes";

test.describe("prerendered HTML (no JavaScript)", () => {
  test("every route has a unique title and meta description", async ({ request }) => {
    const titles = new Set<string>();
    const descriptions = new Set<string>();
    for (const route of ROUTES) {
      const html = await (await request.get(route.path)).text();
      const title = /<title>([^<]+)<\/title>/.exec(html)?.[1];
      const description = /<meta name="description" content="([^"]+)"/.exec(html)?.[1];
      expect(title, `${route.path} title`).toBeTruthy();
      expect(description, `${route.path} meta description`).toBeTruthy();
      titles.add(title!);
      descriptions.add(description!);
    }
    expect(titles.size).toBe(ROUTES.length);
    expect(descriptions.size).toBe(ROUTES.length);
  });

  for (const route of ROUTES) {
    test(`${route.path} contains its h1 in the static HTML`, async ({ request }) => {
      const res = await request.get(route.path);
      expect(res.status()).toBe(200);
      const html = await res.text();
      const h1s = html.match(/<h1\b/g) ?? [];
      expect(h1s, "exactly one h1").toHaveLength(1);
      expect(html).toContain(route.h1);
    });
  }

  test("the footer links to the commit the site was built from", async ({ request }) => {
    const html = await (await request.get("/")).text();
    expect(html).toMatch(/href="https:\/\/github\.com\/Pdf-Leafmark\/pdfleafmark\/commit\/[0-9a-f]{40}"/);
  });

  test("unknown paths get the 404 page", async ({ request }) => {
    const res = await request.get("/does-not-exist/");
    expect(res.status()).toBe(404);
    expect(await res.text()).toContain("Page not found");
  });
});

test.describe("in the browser", () => {
  for (const route of ROUTES) {
    test(`${route.path} loads with no console errors or CSP violations`, async ({ page }) => {
      const problems: string[] = [];
      page.on("console", (msg) => {
        if (msg.type() === "error") problems.push(`console: ${msg.text()}`);
      });
      page.on("pageerror", (err) => problems.push(`pageerror: ${err.message}`));
      await page.addInitScript(() => {
        document.addEventListener("securitypolicyviolation", (e) => {
          console.error(`CSP violation: ${e.violatedDirective} ${e.blockedURI}`);
        });
      });

      await page.goto(route.path);
      await expect(page.getByRole("heading", { level: 1, name: route.h1 })).toBeVisible();
      await page.waitForLoadState("networkidle");
      expect(problems).toEqual([]);
    });
  }

  test("the header All tools link reaches the tool grid from the keyboard", async ({ page }) => {
    await page.goto("/privacy/");
    const link = page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "All tools" });
    await expect(link).toHaveAttribute("href", "/#tools");
    await link.focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/#tools$/);
    await expect(page.getByRole("heading", { level: 2, name: "All tools" })).toBeInViewport();
  });
});
