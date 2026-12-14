/**
 * Optional Firecrawl bootstrap — ONLY when FUTUROS_FIRECRAWL_FALLBACK=1.
 * Production refresh must succeed via fetchOfficial without this module.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

export function firecrawlFallbackEnabled(): boolean {
  return process.env.FUTUROS_FIRECRAWL_FALLBACK === "1";
}

/**
 * Scrape URL to markdown via firecrawl CLI if installed.
 * Returns markdown text or throws. Never call unless fallback enabled.
 */
export function firecrawlScrapeMarkdown(url: string, outName: string): string {
  if (!firecrawlFallbackEnabled()) {
    throw new Error("Firecrawl fallback disabled (set FUTUROS_FIRECRAWL_FALLBACK=1)");
  }
  const outDir = path.join(ROOT, ".firecrawl", "official-fallback");
  mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, outName);
  const r = spawnSync("firecrawl", ["scrape", url, "-o", outPath], {
    encoding: "utf8",
    timeout: 120_000,
  });
  if (r.status !== 0) {
    throw new Error(`firecrawl scrape failed: ${r.stderr || r.stdout}`);
  }
  if (!existsSync(outPath)) {
    writeFileSync(outPath, r.stdout || "");
  }
  return readFileSync(outPath, "utf8");
}
