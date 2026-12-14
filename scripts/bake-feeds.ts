#!/usr/bin/env bun
/**
 * bake-feeds.ts — static RSS 2.0 alert feeds under public/feeds/.
 *
 * Three granularities, all derived from the already-validated data layers
 * (signals > documents > pulse forecasts) — no LLM, no network:
 *
 *   public/feeds/<param>__<ISO3>.xml   per country×parameter cell:
 *                                      signals (preferred — validated claims)
 *                                      merged with top-tier documents
 *                                      (primary/secondary; never "curated"),
 *                                      newest first, max 30 items.
 *   public/feeds/<ISO3>.xml            per country: union of that country's
 *                                      10 parameter feeds, max 50 items.
 *   public/feeds/futuros.xml           regional master: all signals region-wide
 *                                      + pulse forecasts whose citations resolve
 *                                      to a real URL in citations.json, max 100.
 *   public/feeds/index.json            manifest: every feed with title, path,
 *                                      item count + totals.
 *
 * HONESTY CONTRACT: every <link> is a real source_url / document url / resolved
 * citation url already present in the data files. Items without a verifiable
 * link or a parseable date are dropped, never patched. Forecasts whose citation
 * ids don't resolve in citations.json are skipped (counted in the manifest).
 *
 * Idempotent + byte-stable: public/feeds/ is cleared and regenerated each run;
 * items are ordered by date desc then guid; no run timestamps are emitted, so
 * re-runs over unchanged data produce identical bytes.
 *
 * Usage: bun run bake:feeds
 */

import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";

// ---------------------------------------------------------------------------
// Site URL — production host (see public/deck.html `PLATFORM`). Override with
// the SITE_URL env var if the deployment moves.
const SITE_URL = process.env.SITE_URL ?? "https://futuros.xyz";
// ---------------------------------------------------------------------------

const ROOT = new URL("..", import.meta.url).pathname;
const DATA_DIR = join(ROOT, "public", "data");
const SIGNALS_DIR = join(DATA_DIR, "signals");
const DOCS_DIR = join(DATA_DIR, "documents");
const FEEDS_DIR = join(ROOT, "public", "feeds");

const CELL_MAX = 30;
const COUNTRY_MAX = 50;
const MASTER_MAX = 100;

// --- data shapes (as baked on disk) ----------------------------------------

interface ParameterRow {
  slug: string;
  name_es: string;
}

interface GeographyRow {
  iso_code: string;
  name_es: string;
  level: string;
}

interface Signal {
  id: string;
  type: string;
  claim_es: string;
  claim_en?: string;
  figure?: string;
  date: string;
  geography_id: string;
  parameter: string;
  source_url: string;
  source_name: string;
  confidence?: number;
}

interface DocumentItem {
  id: string;
  title: string;
  source: string; // source name (domain)
  source_tier: "primary" | "secondary" | "curated";
  date: string;
  snippet: string;
  url: string;
}

interface Forecast {
  id: string;
  parameter: string;
  geography_iso: string;
  prediction_es: string;
  issued_at: string;
  falsification_criterion_es?: string;
  rationale_es?: string;
  citations?: string[];
}

interface Citation {
  id: string;
  source: string;
  url: string;
}

/** One normalized RSS item, ready to render. */
interface FeedItem {
  title: string;
  link: string;
  description: string;
  /** epoch ms — used for ordering + pubDate rendering */
  ts: number;
  guid: string;
  guidIsPermaLink: boolean;
  sourceName: string;
}

// --- helpers ----------------------------------------------------------------

/** Escape the five XML-significant characters. */
function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Loose URL normalization for signal↔document dedup (mirrors check-signals). */
function normalizeUrl(u: string): string {
  try {
    const url = new URL(u);
    return `${url.hostname.replace(/^www\./, "")}${url.pathname}`.toLowerCase().replace(/\/+$/, "");
  } catch {
    return (u || "").trim().toLowerCase();
  }
}

function readJson<T>(path: string): T | null {
  try {
    return JSON.parse(readFileSync(path, "utf8")) as T;
  } catch {
    return null;
  }
}

function toTs(d: string | undefined): number {
  if (!d) return NaN;
  return new Date(d).getTime();
}

/** date desc, then guid asc — deterministic, byte-stable across runs. */
function byDateThenGuid(a: FeedItem, b: FeedItem): number {
  if (a.ts !== b.ts) return b.ts - a.ts;
  return a.guid < b.guid ? -1 : a.guid > b.guid ? 1 : 0;
}

/** Drop duplicate guids, keeping first occurrence (callers pre-sort by preference). */
function dedupByGuid(items: FeedItem[]): FeedItem[] {
  const seen = new Set<string>();
  return items.filter((it) => {
    if (seen.has(it.guid)) return false;
    seen.add(it.guid);
    return true;
  });
}

function renderFeed(opts: { title: string; description: string; selfPath: string; items: FeedItem[] }): string {
  const lines: string[] = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">`,
    `  <channel>`,
    `    <title>${esc(opts.title)}</title>`,
    `    <link>${esc(SITE_URL)}</link>`,
    `    <atom:link href="${esc(`${SITE_URL}/feeds/${opts.selfPath}`)}" rel="self" type="application/rss+xml"/>`,
    `    <description>${esc(opts.description)}</description>`,
    `    <language>es</language>`,
  ];
  for (const it of opts.items) {
    lines.push(
      `    <item>`,
      `      <title>${esc(it.title)}</title>`,
      `      <link>${esc(it.link)}</link>`,
      `      <description>${esc(it.description)}</description>`,
      `      <pubDate>${new Date(it.ts).toUTCString()}</pubDate>`,
      `      <guid isPermaLink="${it.guidIsPermaLink}">${esc(it.guid)}</guid>`,
      `      <source url="${esc(it.link)}">${esc(it.sourceName)}</source>`,
      `    </item>`,
    );
  }
  lines.push(`  </channel>`, `</rss>`, ``);
  return lines.join("\n");
}

// --- item builders (every link is a real URL from the data files) -----------

function signalToItem(s: Signal): FeedItem | null {
  if (!s.source_url || !s.claim_es) return null;
  const ts = toTs(s.date);
  if (!Number.isFinite(ts)) return null;
  const description = s.figure ? `${s.claim_es} — Cifra citada: ${s.figure}` : s.claim_es;
  return {
    title: s.claim_es,
    link: s.source_url,
    description,
    ts,
    guid: s.id,
    guidIsPermaLink: false,
    sourceName: s.source_name || normalizeUrl(s.source_url).split("/")[0],
  };
}

function docToItem(d: DocumentItem): FeedItem | null {
  if (!d.url || !d.title) return null;
  const ts = toTs(d.date);
  if (!Number.isFinite(ts)) return null;
  return {
    title: d.title,
    link: d.url,
    description: d.snippet || d.title,
    ts,
    guid: d.url,
    guidIsPermaLink: true,
    sourceName: d.source || normalizeUrl(d.url).split("/")[0],
  };
}

function forecastToItem(f: Forecast, citationById: Map<string, Citation>): FeedItem | null {
  // Honesty gate: a forecast only ships if one of its citation ids resolves to
  // a real URL in citations.json. Otherwise it has no verifiable link → skip.
  const cite = (f.citations ?? []).map((id) => citationById.get(id)).find((c) => c?.url);
  if (!cite || !f.prediction_es) return null;
  const ts = toTs(f.issued_at);
  if (!Number.isFinite(ts)) return null;
  const parts = [`Pronóstico: ${f.prediction_es}`];
  if (f.rationale_es) parts.push(`Razonamiento: ${f.rationale_es}`);
  if (f.falsification_criterion_es) parts.push(`Criterio de falsación: ${f.falsification_criterion_es}`);
  return {
    title: `Pronóstico — ${f.prediction_es}`,
    link: cite.url,
    description: parts.join(" "),
    ts,
    guid: f.id,
    guidIsPermaLink: false,
    sourceName: cite.source,
  };
}

// --- main --------------------------------------------------------------------

function main() {
  const parameters = readJson<ParameterRow[]>(join(DATA_DIR, "parameters.json")) ?? [];
  const geographies = readJson<GeographyRow[]>(join(DATA_DIR, "geographies.json")) ?? [];
  const citations = readJson<Citation[]>(join(DATA_DIR, "citations.json")) ?? [];
  const forecastsFile = readJson<{ forecasts: Forecast[] }>(join(DATA_DIR, "pulse", "forecasts.json"));

  const countries = geographies.filter((g) => g.level === "country");
  const region = geographies.find((g) => g.level === "region");
  const paramLabel = new Map(parameters.map((p) => [p.slug, p.name_es]));
  const citationById = new Map(citations.map((c) => [c.id, c]));

  // Idempotent: clear and regenerate the whole output dir.
  if (existsSync(FEEDS_DIR)) rmSync(FEEDS_DIR, { recursive: true });
  mkdirSync(FEEDS_DIR, { recursive: true });

  const manifest: { path: string; title: string; kind: "cell" | "country" | "master"; items: number }[] = [];
  let cellsWritten = 0;
  let cellsSkippedEmpty = 0;
  let droppedNoDate = 0;

  const allSignalItems: FeedItem[] = [];
  const itemsByCountry = new Map<string, FeedItem[]>();

  // 1. Per country×parameter cell feeds — deterministic order: parameters.json
  //    display order × geographies.json country order.
  for (const param of parameters) {
    for (const geo of countries) {
      const cellKey = `${param.slug}__${geo.iso_code}`;
      const signals = readJson<Signal[]>(join(SIGNALS_DIR, `${cellKey}.json`)) ?? [];
      const docs = readJson<DocumentItem[]>(join(DOCS_DIR, `${cellKey}.json`)) ?? [];

      const signalItems: FeedItem[] = [];
      const signalUrls = new Set<string>();
      for (const s of signals) {
        const it = signalToItem(s);
        if (!it) { droppedNoDate++; continue; }
        signalItems.push(it);
        signalUrls.add(normalizeUrl(s.source_url));
      }
      allSignalItems.push(...signalItems);

      // Top-tier documents only (primary/secondary, never "curated"), and skip
      // documents already represented by a validated signal (signal preferred).
      const docItems: FeedItem[] = [];
      for (const d of docs) {
        if (d.source_tier !== "primary" && d.source_tier !== "secondary") continue;
        if (signalUrls.has(normalizeUrl(d.url))) continue;
        const it = docToItem(d);
        if (!it) { droppedNoDate++; continue; }
        docItems.push(it);
      }

      const items = dedupByGuid([...signalItems, ...docItems].sort(byDateThenGuid)).slice(0, CELL_MAX);
      if (items.length === 0) {
        cellsSkippedEmpty++;
        continue;
      }

      const fileName = `${cellKey}.xml`;
      const title = `Futuros — ${paramLabel.get(param.slug) ?? param.slug} · ${geo.name_es}`;
      writeFileSync(
        join(FEEDS_DIR, fileName),
        renderFeed({
          title,
          description: `Señales validadas y documentos citados sobre ${paramLabel.get(param.slug) ?? param.slug} en ${geo.name_es}. Cada ítem enlaza a su fuente original.`,
          selfPath: fileName,
          items,
        }),
      );
      manifest.push({ path: `feeds/${fileName}`, title, kind: "cell", items: items.length });
      cellsWritten++;

      const bucket = itemsByCountry.get(geo.iso_code) ?? [];
      bucket.push(...items);
      itemsByCountry.set(geo.iso_code, bucket);
    }
  }

  // 2. Per-country feeds — union of that country's parameter feeds.
  let countriesWritten = 0;
  for (const geo of countries) {
    const pooled = itemsByCountry.get(geo.iso_code) ?? [];
    const items = dedupByGuid(pooled.sort(byDateThenGuid)).slice(0, COUNTRY_MAX);
    if (items.length === 0) continue;
    const fileName = `${geo.iso_code}.xml`;
    const title = `Futuros — ${geo.name_es}`;
    writeFileSync(
      join(FEEDS_DIR, fileName),
      renderFeed({
        title,
        description: `Alertas Futuros para ${geo.name_es}: señales validadas y documentos citados en los 10 parámetros. Cada ítem enlaza a su fuente original.`,
        selfPath: fileName,
        items,
      }),
    );
    manifest.push({ path: `feeds/${fileName}`, title, kind: "country", items: items.length });
    countriesWritten++;
  }

  // 3. Regional master — all signals region-wide + verifiable pulse forecasts.
  const forecasts = forecastsFile?.forecasts ?? [];
  const forecastItems: FeedItem[] = [];
  let forecastsSkipped = 0;
  for (const f of forecasts) {
    const it = forecastToItem(f, citationById);
    if (it) forecastItems.push(it);
    else forecastsSkipped++;
  }
  const masterItems = dedupByGuid([...allSignalItems, ...forecastItems].sort(byDateThenGuid)).slice(0, MASTER_MAX);
  const masterTitle = `Futuros — ${region?.name_es ?? "América Latina y el Caribe"}`;
  writeFileSync(
    join(FEEDS_DIR, "futuros.xml"),
    renderFeed({
      title: masterTitle,
      description:
        "Alertas regionales Futuros: señales validadas de los 25 países y pronósticos del Pulse con citación verificable. Cada ítem enlaza a su fuente original.",
      selfPath: "futuros.xml",
      items: masterItems,
    }),
  );
  manifest.push({ path: "feeds/futuros.xml", title: masterTitle, kind: "master", items: masterItems.length });

  // 4. Manifest — no run timestamp: byte-stable when inputs are unchanged.
  const xmlFiles = readdirSync(FEEDS_DIR).filter((f) => f.endsWith(".xml")).length;
  const index = {
    site: SITE_URL,
    total_feeds: xmlFiles,
    cells_written: cellsWritten,
    cells_skipped_empty: cellsSkippedEmpty,
    countries_written: countriesWritten,
    forecasts_included: forecastItems.length,
    forecasts_skipped_unverifiable: forecastsSkipped,
    feeds: manifest,
  };
  writeFileSync(join(FEEDS_DIR, "index.json"), JSON.stringify(index, null, 2) + "\n");

  console.log(
    `[bake:feeds] wrote ${xmlFiles} feeds (${cellsWritten} cells, ${countriesWritten} countries, 1 master) + index.json`,
  );
  console.log(
    `[bake:feeds] skipped: ${cellsSkippedEmpty} empty cells, ${forecastsSkipped} forecasts without verifiable citation, ${droppedNoDate} items without parseable date`,
  );
  return { written: xmlFiles };
}

if (import.meta.main) {
  try {
    main();
  } catch (e) {
    console.error("[bake:feeds] failed:", e);
    process.exit(1);
  }
}

export { main as bakeFeeds };
