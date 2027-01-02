/* The site served at /satisfactorytools/ as GitHub Pages does, and a browser to open it in,
 * for browser-check.js and feature-check.js. Needs Playwright (`npm i --no-save
 * playwright@1.56.1`); CHROMIUM_PATH uses a Chrome that's already installed. */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

export const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const BASE_PATH = "/satisfactorytools/";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".json": "application/json", ".txt": "text/plain" };

// Nothing outside the site's own folder is served: a request for it is a mistake, and 404s.
const server = http.createServer((req, res) => {
  const url = decodeURIComponent(new URL(req.url, "http://x").pathname);
  let file = url.startsWith(BASE_PATH) ? path.join(ROOT, url.slice(BASE_PATH.length) || "index.html") : null;
  if (file && file.endsWith(path.sep)) file += "index.html";
  if (!file || !file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream" });
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
export const base = `http://127.0.0.1:${server.address().port}${BASE_PATH}`;
export const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
export const close = async () => { await browser.close(); server.close(); };
export const TOOLS = ["planner", "splitters", "overclock", "extract", "power", "items/Computer", "compare/Computer", "milestones", "logistics", "sink"];

/** Collects what a page should never do: script errors, policy violations, outside requests. */
export async function watch(page) {
  const errors = [], outside = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("request", (r) => { if (!r.url().startsWith(base) && !/^(data|blob):/.test(r.url())) outside.push(r.url()); });
  await page.addInitScript(() => { window.__csp = []; document.addEventListener("securitypolicyviolation", (e) => window.__csp.push(e.violatedDirective + " " + e.blockedURI)); });
  return { errors, outside, csp: () => page.evaluate(() => window.__csp) };
}
