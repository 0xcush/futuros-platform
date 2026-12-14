/**
 * Enrichment pass — runs AFTER fetch-and-bake.ts.
 *
 * Uses:
 *   - Exa (neural web search) → top 5 recent articles per (param × country)
 *                                Writes to public/data/news/<slug>__<iso>.json
 *   - Voyage (embeddings)     → writes a tiny embedding per cache row to
 *                                public/data/embeddings.json for an offline
 *                                "find similar" feature.
 *
 * Tavily is wired but disabled by default (would multiply LLM cost; we already
 * have rich WB-derived overviews).
 *
 * Reads keys from .env.local.
 *
 * Usage:
 *   bun run scripts/enrich.ts                  # all enrichment passes
 *   bun run scripts/enrich.ts --news-only      # just news via Exa
 *   bun run scripts/enrich.ts --skip-news      # skip Exa
 *   bun run scripts/enrich.ts --embed          # also write embeddings.json
 *   bun run scripts/enrich.ts --countries=MEX,BRA  # subset
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const OUT = path.join(ROOT, "public", "data");

const args = new Set(process.argv.slice(2));
const countriesArg = process.argv.find((a) => a.startsWith("--countries="))?.split("=")[1];
const daysBackArg = process.argv.find((a) => a.startsWith("--days-back="))?.split("=")[1];
const SKIP_NEWS = args.has("--skip-news");
const NEWS_ONLY = args.has("--news-only");
const DO_EMBED = args.has("--embed");
const DAYS_BACK = daysBackArg ? Math.max(1, parseInt(daysBackArg, 10)) : 365;

// Load .env.local manually
async function loadEnv() {
  try {
    const txt = await fs.readFile(path.join(ROOT, ".env.local"), "utf8");
    for (const line of txt.split(/\r?\n/)) {
      const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
      if (m) process.env[m[1]] = m[2];
    }
  } catch {/* no .env.local — caller can pass keys via shell env */}
}

interface Param { slug: string; name_es: string }
interface Geo { iso_code: string; name_es: string; level: string }

async function readJson<T>(p: string): Promise<T> {
  return JSON.parse(await fs.readFile(p, "utf8")) as T;
}

interface ExaResult {
  id: string;
  title: string;
  url: string;
  publishedDate?: string;
  text?: string;
  highlights?: string[];
  score?: number;
}

async function exaSearch(query: string, opts: { numResults?: number; daysBack?: number } = {}): Promise<ExaResult[]> {
  const key = process.env.EXA_API_KEY;
  if (!key) return [];
  const startPublishedDate = opts.daysBack
    ? new Date(Date.now() - opts.daysBack * 24 * 60 * 60 * 1000).toISOString()
    : undefined;
  const body = {
    query,
    numResults: opts.numResults ?? 5,
    type: "neural",
    contents: { highlights: { numSentences: 2, highlightsPerUrl: 2 }, summary: { query } },
    ...(startPublishedDate ? { startPublishedDate } : {}),
    livecrawl: "fallback",
  };
  try {
    const res = await fetch("https://api.exa.ai/search", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-api-key": key },
      body: JSON.stringify(body),
    });
    if (!res.ok) return [];
    const json = (await res.json()) as { results: ExaResult[] };
    return json.results ?? [];
  } catch {
    return [];
  }
}

interface NewsItem {
  id: string;
  title: string;
  source: string;
  date: string;
  snippet: string;
  url: string;
  parameter: string;
  geography_id: string;
  lang: "es" | "en" | "pt";
}

const PARAM_QUERY_TEMPLATES: Record<string, (countryEs: string) => string> = {
  salud: (c) => `${c} sistema de salud reforma cobertura sanitaria 2024`,
  educacion: (c) => `${c} reforma educativa aprendizajes PISA cobertura escolar 2024`,
  "trabajo-economia": (c) => `${c} empleo formalidad informalidad PIB crecimiento desigualdad 2024`,
  seguridad: (c) => `${c} seguridad ciudadana homicidios crimen organizado 2024`,
  "justicia-estado-derecho": (c) => `${c} estado de derecho corrupción justicia independencia judicial 2024`,
  "medio-ambiente-clima": (c) => `${c} cambio climático emisiones deforestación renovables 2024`,
  infraestructura: (c) => `${c} infraestructura banda ancha conectividad transporte 2024`,
  "innovacion-soberania-tecnologica": (c) => `${c} innovación tecnología I+D inteligencia artificial soberanía digital 2024`,
  "cohesion-social-inclusion": (c) => `${c} desigualdad inclusión género pueblos indígenas afrodescendientes 2024`,
  "gobernanza-democratica": (c) => `${c} democracia transparencia integridad electoral participación 2024`,
};

function hostnameOf(url: string): string {
  try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; }
}

function snippetOf(r: ExaResult): string {
  if (r.highlights?.length) return r.highlights.join(" … ");
  if (r.text) return r.text.slice(0, 240);
  return "";
}

async function enrichNews(params: Param[], countries: Geo[]) {
  if (!process.env.EXA_API_KEY) {
    console.log("[enrich:news] no EXA_API_KEY in env — skipping news enrichment");
    return;
  }
  await fs.mkdir(path.join(OUT, "news"), { recursive: true });

  const filter = countriesArg ? new Set(countriesArg.split(",")) : null;

  let total = 0;
  let withResults = 0;
  for (const param of params) {
    const tpl = PARAM_QUERY_TEMPLATES[param.slug];
    if (!tpl) continue;

    for (const geo of countries) {
      if (filter && !filter.has(geo.iso_code)) continue;
      if (geo.level !== "country") continue;
      const query = tpl(geo.name_es);
      const results = await exaSearch(query, { numResults: 5, daysBack: DAYS_BACK });
      total++;
      const filename = `${param.slug}__${geo.iso_code}.json`;
      if (results.length === 0) {
        // Overwrite stale data with empty array so the UI doesn't show old links
        // when nothing fresh exists in the requested window.
        await fs.writeFile(path.join(OUT, "news", filename), "[]");
        await new Promise((r) => setTimeout(r, 250));
        continue;
      }
      withResults++;

      const items: NewsItem[] = results.map((r) => ({
        id: r.id,
        title: r.title,
        source: hostnameOf(r.url) || "Fuente",
        date: r.publishedDate ?? "",
        snippet: snippetOf(r),
        url: r.url,
        parameter: param.slug,
        geography_id: geo.iso_code,
        lang: "es",
      }));
      await fs.writeFile(path.join(OUT, "news", filename), JSON.stringify(items, null, 2));
      process.stdout.write(`[enrich:news] ${filename} (${items.length})\n`);

      // Be polite — Exa free tier is limited
      await new Promise((r) => setTimeout(r, 250));
    }
  }
  console.log(`[enrich:news] done — ${withResults}/${total} (param × country) keys with results`);
}

interface VoyageEmbedResponse {
  data: { embedding: number[]; index: number }[];
}

async function voyageEmbed(texts: string[]): Promise<number[][]> {
  const key = process.env.VOYAGE_API_KEY;
  if (!key) return texts.map(() => []);
  try {
    const res = await fetch("https://api.voyageai.com/v1/embeddings", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({ input: texts, model: "voyage-3", input_type: "document" }),
    });
    if (!res.ok) return texts.map(() => []);
    const json = (await res.json()) as VoyageEmbedResponse;
    return json.data.map((d) => d.embedding);
  } catch {
    return texts.map(() => []);
  }
}

async function enrichEmbeddings(params: Param[], countries: Geo[]) {
  if (!process.env.VOYAGE_API_KEY) {
    console.log("[enrich:embed] no VOYAGE_API_KEY — skipping");
    return;
  }
  const all: { key: string; param: string; geo: string; vec: number[] }[] = [];

  // Build doc texts
  const docs: { key: string; param: string; geo: string; text: string }[] = [];
  for (const param of params) {
    for (const geo of countries) {
      if (geo.level !== "country") continue;
      const filename = `${param.slug}__${geo.iso_code}.json`;
      try {
        const env = await readJson<{ payload: { overview_md: string; geography_label: string } }>(
          path.join(OUT, "parameter-cache", filename),
        );
        const text = `${env.payload.geography_label} · ${param.name_es}\n\n${env.payload.overview_md}`.slice(0, 1500);
        docs.push({ key: `${param.slug}__${geo.iso_code}`, param: param.slug, geo: geo.iso_code, text });
      } catch {/* missing — skip */}
    }
  }
  console.log(`[enrich:embed] embedding ${docs.length} docs in batches of 16…`);

  // Voyage allows up to 128 inputs per call; 16 is gentle
  for (let i = 0; i < docs.length; i += 16) {
    const batch = docs.slice(i, i + 16);
    const vecs = await voyageEmbed(batch.map((d) => d.text));
    for (let j = 0; j < batch.length; j++) {
      all.push({ key: batch[j]!.key, param: batch[j]!.param, geo: batch[j]!.geo, vec: vecs[j] ?? [] });
    }
    process.stdout.write(`[enrich:embed] ${Math.min(i + 16, docs.length)}/${docs.length}\n`);
    await new Promise((r) => setTimeout(r, 200));
  }

  await fs.writeFile(
    path.join(OUT, "embeddings.json"),
    JSON.stringify({ model: "voyage-3", dim: 1024, count: all.length, vectors: all }, null, 0),
  );
  console.log(`[enrich:embed] wrote ${all.length} vectors → public/data/embeddings.json`);
}

async function main() {
  await loadEnv();

  console.log(`[enrich] EXA_API_KEY: ${process.env.EXA_API_KEY ? "set" : "missing"}`);
  console.log(`[enrich] VOYAGE_API_KEY: ${process.env.VOYAGE_API_KEY ? "set" : "missing"}`);

  const params = await readJson<Param[]>(path.join(OUT, "parameters.json"));
  const geos = await readJson<Geo[]>(path.join(OUT, "geographies.json"));
  const countries = geos.filter((g) => g.level === "country");

  if (NEWS_ONLY || !SKIP_NEWS) {
    await enrichNews(params, countries);
  }
  if (DO_EMBED) {
    await enrichEmbeddings(params, countries);
  }

  console.log(`[enrich] done`);
}

main().catch((err) => { console.error("[enrich] failed:", err); process.exit(1); });
