/**
 * ingest-documents.ts — multi-provider document (newspaper/RSS/gazette/search)
 * ingestion. Replaces the news half of enrich.ts (enrich.ts is kept for
 * --embed only). Free-first: GDELT + RSS + gazettes need no key; Exa is the
 * keyed fallback.
 *
 * For every (parameter × country) it runs the document adapter across all
 * enabled providers, merges + dedups + tier-ranks, then writes:
 *   - public/data/documents/<param>__<iso>.json  (DocumentItem[], full schema)
 *   - public/data/news/<param>__<iso>.json        (NewsItem projection — legacy
 *     compatibility so fetchNews()/NewsfeedBlock keep working unchanged)
 *
 * Idempotent: each key's files are overwritten each run. An empty window writes
 * [] so the UI never shows stale links. Failure-isolated per provider/query.
 *
 * Usage:
 *   bun run scripts/ingest-documents.ts                  # all params × countries
 *   bun run scripts/ingest-documents.ts --countries=MEX,BRA
 *   bun run scripts/ingest-documents.ts --days-back=30
 *   bun run scripts/ingest-documents.ts --no-preserve    # let an empty fetch wipe a cell
 *
 * Corpus-preserving floor (default ON): a query returning ZERO docs keeps the
 * cell's existing file rather than wiping it — almost always a transient provider
 * throttle/outage (Exa 429, GDELT rate-limit), not a genuinely empty window.
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { makeDocumentAdapter, type DocumentItem, type DocumentQuery, type DocumentData } from "./sources/lib";
import { ALL_PROVIDERS } from "./sources/providers";
import { OBSERVATORY_PROVIDERS } from "./sources/observatory";
import { PERPLEXITY_PROVIDERS } from "./sources/perplexity";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const OUT = path.join(ROOT, "public", "data");

/** News/document providers + the observatory (PEN DSpace) + Perplexity (dormant
 *  until PERPLEXITY_API_KEY is set) document providers. */
const PROVIDERS = [...ALL_PROVIDERS, ...OBSERVATORY_PROVIDERS, ...PERPLEXITY_PROVIDERS];

interface Param { slug: string; name_es: string }
interface Geo { iso_code: string; name_es: string; name_en?: string; level: string }

async function readJson<T>(p: string): Promise<T> {
  return JSON.parse(await fs.readFile(p, "utf8")) as T;
}

async function loadEnv() {
  try {
    const txt = await fs.readFile(path.join(ROOT, ".env.local"), "utf8");
    for (const line of txt.split(/\r?\n/)) {
      const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
    }
  } catch {/* no .env.local — keys may come from shell env */}
}

/** Project a DocumentItem onto the legacy NewsItem shape consumed by the UI. */
function toNewsItem(d: DocumentItem) {
  return {
    id: d.url, // legacy NewsItem.id was the url/exa id
    title: d.title,
    source: d.source,
    date: d.date,
    snippet: d.snippet,
    url: d.url,
    parameter: d.parameter,
    geography_id: d.geography_id,
    lang: d.lang,
  };
}

export interface DocumentsRunResult {
  keysTotal: number;
  keysWithResults: number;
  docsWritten: number;
  perProvider: Record<string, number>;
  keysPreserved: number;
}

export async function runDocuments(opts: {
  countries?: string[] | null;
  daysBack?: number;
  preserve?: boolean;
} = {}): Promise<DocumentsRunResult> {
  await loadEnv();
  const daysBack = opts.daysBack ?? 365;
  const preserve = opts.preserve ?? true;
  const filter = opts.countries && opts.countries.length ? new Set(opts.countries) : null;

  const params = await readJson<Param[]>(path.join(OUT, "parameters.json"));
  const geos = await readJson<Geo[]>(path.join(OUT, "geographies.json"));
  const countries = geos.filter((g) => g.level === "country" && (!filter || filter.has(g.iso_code)));

  await fs.mkdir(path.join(OUT, "documents"), { recursive: true });
  await fs.mkdir(path.join(OUT, "news"), { recursive: true });

  console.log(
    `[documents] enabled providers: ${PROVIDERS.filter((p) => p.enabled()).map((p) => p.key).join(", ") || "none"}` +
    `; disabled: ${PROVIDERS.filter((p) => !p.enabled()).map((p) => p.key).join(", ") || "none"}`,
  );

  const queries: DocumentQuery[] = [];
  for (const param of params) {
    for (const geo of countries) {
      queries.push({
        parameter: param.slug,
        geography_id: geo.iso_code,
        country_es: geo.name_es,
        country_en: geo.name_en ?? geo.name_es,
        daysBack,
      });
    }
  }

  const perProvider: Record<string, number> = {};
  let docsWritten = 0;
  let keysWithResults = 0;
  let keysPreserved = 0;

  // Corpus-preserving floor (default ON): a query that returns ZERO docs — almost
  // always a transient provider throttle/outage (e.g. Exa 429, GDELT rate-limit),
  // not a genuinely empty window — must NOT wipe a cell that already has docs.
  // We keep the existing file instead. A non-empty result still overwrites (fresh
  // wins, stale links drop). `--no-preserve` restores the old hard-overwrite.
  const writeKey = async (d: DocumentData) => {
    const fname = `${d.parameter}__${d.geography_id}.json`;
    const docPath = path.join(OUT, "documents", fname);
    if (d.items.length === 0 && preserve) {
      let existing = 0;
      try { existing = (JSON.parse(await fs.readFile(docPath, "utf8")) as unknown[]).length; } catch { /* no file */ }
      if (existing > 0) { keysPreserved++; return; } // keep prior docs + news untouched
    }
    await fs.writeFile(docPath, JSON.stringify(d.items, null, 2) + "\n");
    await fs.writeFile(path.join(OUT, "news", fname), JSON.stringify(d.items.map(toNewsItem), null, 2) + "\n");
    if (d.items.length) {
      keysWithResults++;
      docsWritten += d.items.length;
      for (const it of d.items) perProvider[it.provider] = (perProvider[it.provider] ?? 0) + 1;
      process.stdout.write(`[documents] ${fname} (${d.items.length})\n`);
    }
  };

  const adapter = makeDocumentAdapter(PROVIDERS, { name: "news-documents", limit: 12, queryConcurrency: 6 });
  const all = await adapter.run(queries);
  for (const d of all) await writeKey(d);

  console.log(
    `[documents] done — ${keysWithResults}/${queries.length} keys with results, ` +
    `${docsWritten} docs (${Object.entries(perProvider).map(([k, n]) => `${k}:${n}`).join(", ") || "—"})` +
    (keysPreserved ? ` · ${keysPreserved} cells preserved (empty fetch, kept prior docs)` : ""),
  );

  return { keysTotal: queries.length, keysWithResults, docsWritten, perProvider, keysPreserved };
}

// CLI shim.
if (import.meta.main) {
  const countriesArg = process.argv.find((a) => a.startsWith("--countries="))?.split("=")[1];
  const daysBackArg = process.argv.find((a) => a.startsWith("--days-back="))?.split("=")[1];
  runDocuments({
    countries: countriesArg ? countriesArg.split(",") : null,
    daysBack: daysBackArg ? Math.max(1, parseInt(daysBackArg, 10)) : 365,
    preserve: !process.argv.includes("--no-preserve"),
  }).catch((err) => {
    console.error("[documents] failed:", err);
    process.exit(1);
  });
}
