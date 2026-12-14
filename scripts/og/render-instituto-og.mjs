#!/usr/bin/env node
// Renders scripts/og/instituto-og.html to public/og/instituto.png (1200x630), the
// link-preview image for /investigacion. Run by hand when the card changes; it is
// not part of `bun run build`, so the committed PNG is the source of truth for
// crawlers. Needs a Chromium and network for Google Fonts:
//
//   PLAYWRIGHT_CORE=/path/to/playwright-core/index.mjs node scripts/og/render-instituto-og.mjs
//
// PLAYWRIGHT_CORE defaults to the `playwright-core` package resolvable from here.
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, resolve } from "node:path";
import { mkdirSync } from "node:fs";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../..");
const spec = process.env.PLAYWRIGHT_CORE ? pathToFileURL(process.env.PLAYWRIGHT_CORE).href : "playwright-core";
const { chromium } = await import(spec);

const out = resolve(root, "public/og/instituto.png");
mkdirSync(dirname(out), { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
await page.goto(pathToFileURL(resolve(here, "instituto-og.html")).href, { waitUntil: "networkidle" });
await page.evaluate(() => document.fonts.ready);
const families = await page.evaluate(() => [...document.fonts].filter((f) => f.status === "loaded").map((f) => f.family));
if (!families.some((f) => f.includes("Inter"))) throw new Error("Inter did not load; refusing to render with a fallback font");
await page.screenshot({ path: out, type: "png" });
await browser.close();
console.log(`wrote ${out}`);
