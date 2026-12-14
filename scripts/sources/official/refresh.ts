#!/usr/bin/env bun
/**
 * Refresh curated NSO JSON from first-party HTML/PDF (no Firecrawl required).
 *
 * Usage:
 *   bun run scripts/sources/official/refresh.ts              # dry-run all writable
 *   bun run scripts/sources/official/refresh.ts --write       # apply merges
 *   bun run scripts/sources/official/refresh.ts --only=hti-ihsi-home-ipc
 *   bun run scripts/sources/official/refresh.ts --probe       # include probe_only
 *   FUTUROS_FIRECRAWL_FALLBACK=1 …                           # last-resort scrape
 *
 * Cadence: monthly (or weekly for CPI) from ops / futuros-tick meta — not every tick.
 */
import { writableSources, OFFICIAL_SOURCES } from "./registry";
import { fetchOfficial, fetchOfficialCurl } from "./fetch";
import { runParser, pdftotext } from "./parsers";
import { planMerge, applyMerge } from "./merge-nso";
import { firecrawlFallbackEnabled } from "./firecrawl-fallback";
import type { OfficialSource } from "./types";

const args = process.argv.slice(2);
const WRITE = args.includes("--write");
const PROBE = args.includes("--probe");
const FORCE = args.includes("--force");
const only = args.find((a) => a.startsWith("--only="))?.slice("--only=".length);

function pickSources(): OfficialSource[] {
  let list = PROBE ? [...OFFICIAL_SOURCES] : writableSources();
  if (only) list = list.filter((s) => s.id === only || s.iso3 === only.toUpperCase());
  return list;
}

async function loadPayload(source: OfficialSource): Promise<{ html?: string; text?: string; path: string }> {
  try {
    const cached = source.insecure_tls
      ? await fetchOfficialCurl(source.url, { insecure_tls: true, force: FORCE })
      : await fetchOfficial(source.url, { force: FORCE, insecure_tls: source.insecure_tls });
    if (source.kind === "pdf_text") {
      return { text: pdftotext(cached.path), path: cached.path };
    }
    return { html: cached.bytes.toString("utf8"), path: cached.path };
  } catch (err) {
    if (firecrawlFallbackEnabled()) {
      console.warn(`  [fallback] direct fetch failed for ${source.id}: ${(err as Error).message}`);
      const { firecrawlScrapeMarkdown } = await import("./firecrawl-fallback");
      const md = firecrawlScrapeMarkdown(source.url, `${source.id}.md`);
      return { html: md, text: md, path: "(firecrawl)" };
    }
    throw err;
  }
}

async function main(): Promise<void> {
  const sources = pickSources();
  console.log(
    `official-docs refresh · ${sources.length} source(s) · ${WRITE ? "WRITE" : "dry-run"} · firecrawl_fallback=${firecrawlFallbackEnabled() ? "on" : "off"}`,
  );

  let ok = 0;
  let fail = 0;
  let changed = 0;

  for (const source of sources) {
    process.stdout.write(`· ${source.id} … `);
    try {
      const payload = await loadPayload(source);
      const parsed = runParser(source, payload);
      console.log(parsed.evidence);

      if (source.probe_only || !source.nso_indicator_id || source.iso3 === "MULTI") {
        ok++;
        continue;
      }
      if (parsed.points.length === 0) {
        console.log(`  (no points — skip merge)`);
        ok++;
        continue;
      }

      // BLZ parser returns only the release year — merge that one point onto series
      const plan = planMerge(source.iso3, source.nso_indicator_id, parsed.points, {
        citation_url: parsed.citation_url,
      });
      console.log(
        `  merge ${plan.indicator_id}: +[${plan.added_years}] Δ[${plan.updated_years}] changed=${plan.changed}`,
      );
      if (WRITE && plan.changed) {
        applyMerge(plan, {
          citation_url: parsed.citation_url,
          refresh_note: parsed.evidence,
        });
        changed++;
      } else if (WRITE && !plan.changed) {
        console.log(`  (series already current)`);
      }
      ok++;
    } catch (err) {
      fail++;
      console.log(`FAIL ${(err as Error).message}`);
    }
  }

  console.log(`\ndone: ok=${ok} fail=${fail} written=${changed}`);
  if (fail > 0) process.exitCode = 1;
}

main();
