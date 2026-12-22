#!/usr/bin/env node
/**
 * Minimal static server for the built site (out/), used by the Playwright tests.
 * Applies out/_headers the way Cloudflare Pages does (rules in file order, `/*` splats,
 * `! Name` detaches), so tests run with the real CSP enforced by the browser.
 * No dependencies. Not for production: Cloudflare Pages serves the site.
 */
import { createReadStream } from "node:fs";
import { readdir, readFile, stat } from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { pathToFileURL } from "node:url";

const ROOT = path.resolve(process.argv[2] ?? "out");
const PORT = Number(process.env.PORT ?? 4173);

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".txt": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".wasm": "application/wasm",
  ".pdf": "application/pdf",
};

/** Parses a Cloudflare Pages _headers file into [{ pattern, ops: [{ detach?, name, value? }] }]. */
export function parseHeaders(text) {
  const rules = [];
  for (const raw of text.split(/\r?\n/)) {
    if (!raw.trim() || raw.trimStart().startsWith("#")) continue;
    if (!/^\s/.test(raw)) {
      rules.push({ pattern: raw.trim(), ops: [] });
      continue;
    }
    const line = raw.trim();
    const rule = rules.at(-1);
    if (!rule) continue;
    if (line.startsWith("!")) {
      rule.ops.push({ detach: true, name: line.slice(1).trim().toLowerCase() });
    } else {
      const i = line.indexOf(":");
      rule.ops.push({ name: line.slice(0, i).trim().toLowerCase(), value: line.slice(i + 1).trim() });
    }
  }
  return rules;
}

function matches(pattern, urlPath) {
  if (pattern.endsWith("*")) return urlPath.startsWith(pattern.slice(0, -1));
  return pattern === urlPath;
}

/** Returns the headers for a URL path: matching rules applied in order, joining repeats like Cloudflare. */
export function headersFor(rules, urlPath) {
  const out = new Map();
  for (const rule of rules) {
    if (!matches(rule.pattern, urlPath)) continue;
    for (const op of rule.ops) {
      if (op.detach) out.delete(op.name);
      else out.set(op.name, out.has(op.name) ? `${out.get(op.name)}, ${op.value}` : op.value);
    }
  }
  return out;
}

async function resolveFile(urlPath) {
  const target = path.join(ROOT, decodeURIComponent(urlPath));
  if (target !== ROOT && !target.startsWith(ROOT + path.sep)) return null;
  for (const candidate of [target, path.join(target, "index.html"), `${target}.html`]) {
    try {
      if ((await stat(candidate)).isFile()) return candidate;
    } catch {}
  }
  return null;
}

/** Maps each built route without its trailing slash to its canonical path: /privacy -> /privacy/. */
async function findRedirects() {
  const redirects = new Map();
  let files = [];
  try {
    files = await readdir(ROOT, { recursive: true });
  } catch {
    console.warn("serve-out: output folder not found, run `pnpm build` first");
  }
  for (const file of files) {
    if (path.basename(file) !== "index.html" || file === "index.html") continue;
    const route = `/${path.dirname(file).split(path.sep).join("/")}`;
    redirects.set(route, `${route}/`);
  }
  return redirects;
}

async function start() {
  let rules = [];
  try {
    rules = parseHeaders(await readFile(path.join(ROOT, "_headers"), "utf8"));
  } catch {
    console.warn("serve-out: no _headers file found, serving without custom headers");
  }

  const redirects = await findRedirects();

  const server = http.createServer(async (req, res) => {
    const urlPath = new URL(req.url ?? "/", "http://localhost").pathname;
    // Like Cloudflare Pages: /privacy -> /privacy/. The target comes from the build output, not the
    // request, so a crafted path such as //x//evil.com/... cannot redirect to another site.
    const redirect = redirects.get(urlPath);
    if (redirect) {
      res.writeHead(308, { Location: redirect }).end();
      return;
    }
    const file = await resolveFile(urlPath);
    const status = file ? 200 : 404;
    const body = file ?? path.join(ROOT, "404.html");
    const headers = Object.fromEntries(headersFor(rules, urlPath));
    // This server is plain http on 127.0.0.1. Production is https-only on Cloudflare, where
    // upgrade-insecure-requests is harmless, but here WebKit would rewrite every asset URL to
    // https and break the page. Drop only that directive; the rest of the CSP is enforced as deployed.
    if (headers["content-security-policy"]) {
      headers["content-security-policy"] = headers["content-security-policy"]
        .replace(/;\s*upgrade-insecure-requests\b/, "");
    }
    headers["content-type"] = TYPES[path.extname(body)] ?? "application/octet-stream";
    res.writeHead(status, headers);
    createReadStream(body).pipe(res);
  });

  server.listen(PORT, "127.0.0.1", () => {
    console.log(`serve-out: http://127.0.0.1:${PORT} (serving ${path.relative(process.cwd(), ROOT)})`);
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) start();
