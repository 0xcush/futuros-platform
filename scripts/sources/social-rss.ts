/**
 * social-rss.ts — national-press provider (the DOMESTIC pulse the GKG layer couldn't give).
 *
 * The GKG global files are foreign-outlet-dominated, so per-country press topics were
 * either empty (local-only) or wrong-geo. This provider reads a curated registry of
 * LIVE-validated national news RSS/Atom feeds (national-feeds.json — 2-4 leading
 * domestic outlets per country, discovered + double-checked by agents) and turns each
 * country's own headlines into the press-pulse. Because every item is domestic by
 * construction, its topics are real local civic conversation, not name-drops.
 *
 * Keyless. Single-flight: all feeds fetched once per bake, cached, then served per
 * (pillar × country) cell. Dependency-free RSS/Atom parse (regex over items). Honesty:
 * posts are real headlines + links from real national outlets; aggregates derived.
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { type DocumentQuery, type DocLang, mapLimit, cleanSnippet, normalizeUrl, sha1 } from "./lib";
import type { SocialProvider, SocialPost, SocialFetchResult, DailyPoint } from "./social";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FEEDS_PATH = path.join(__dirname, "national-feeds.json");

interface Feed { outlet: string; url: string; lang: string }
type Registry = Record<string, Feed[]>;

// ─── Broad pillar classification (domestic-news titles → pillar) ───────────────
const PILLAR_KW: Record<string, string[]> = {
  salud: ["salud", "hospital", "enferm", "sanitari", "medic", "vacun", "saude", "sus ", "epidemi", "virus", "cancer", "dengue"],
  educacion: ["educaci", "escuela", "universidad", "docente", "estudiante", "colegio", "educacao", "escola", "aprendiz", "beca"],
  "trabajo-economia": ["econom", "empleo", "desemple", "inflaci", "salario", "pobreza", "mercado", "dolar", "peso", "fiscal", "impuesto", "deuda", "emprego", "juros", "banco central", "pib", "reservas"],
  seguridad: ["segurid", "crimen", "narco", "homicid", "violenc", "cartel", "policia", "delito", "secuestr", "seguranca", "asesinat", "sicari", "extorsi"],
  "justicia-estado-derecho": ["justicia", "corte", "juez", "fiscal", "corrupci", "tribunal", "impunidad", "justica", "corrupcao", "sentencia", "condena", "investigaci"],
  "medio-ambiente-clima": ["clima", "ambient", "deforest", "incendi", "sequia", "inundaci", "emisi", "renovable", "contaminaci", "ambiente", "desmatament", "energia"],
  infraestructura: ["infraestructura", "carretera", "transporte", "aeropuerto", "puerto", "obra", "electric", "agua potable", "banda ancha", "vial", "metro", "peaje"],
  "innovacion-soberania-tecnologica": ["tecnolog", "inteligencia artificial", "digital", "ciber", "ciencia", "innovaci", "startup", "internet", "datos", "ia "],
  "cohesion-social-inclusion": ["desigualdad", "indigena", "genero", "migraci", "inclusi", "refugiad", "feminicid", "discriminaci", "pobreza", "pueblos"],
  "gobernanza-democratica": ["elecci", "presidente", "gobierno", "congreso", "senado", "democracia", "partido", "ministr", "diputad", "gobernador", "alcalde", "constituci", "eleicao", "governo", "voto", "campaña", "asamblea", "reforma"],
};
function fold(s: string): string {
  return (s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
}
function classify(title: string): string | null {
  const f = ` ${fold(title)} `;
  let best: string | null = null;
  for (const [p, kws] of Object.entries(PILLAR_KW)) if (kws.some((k) => f.includes(k))) return p; // first match
  return best;
}

// ─── Dependency-free RSS / Atom item parse ────────────────────────────────────
interface Item { title: string; url: string; date: string }
function decodeXml(s: string): string {
  return (s || "").replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => { try { return String.fromCodePoint(parseInt(h, 16)); } catch { return ""; } })
    .replace(/&#(\d+);/g, (_, d) => { try { return String.fromCodePoint(+d); } catch { return ""; } })
    .replace(/&[a-z]+;/gi, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}
function tag(block: string, name: string): string {
  const m = block.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`, "i"));
  return m ? m[1] : "";
}
function parseFeed(xml: string): Item[] {
  const items: Item[] = [];
  const blocks = xml.match(/<(item|entry)[\s>][\s\S]*?<\/(item|entry)>/gi) ?? [];
  for (const b of blocks) {
    const title = decodeXml(tag(b, "title"));
    if (!title || title.length < 8) continue;
    let url = decodeXml(tag(b, "link"));
    if (!url) { const m = b.match(/<link[^>]*href=["']([^"']+)["']/i); if (m) url = m[1]; }
    const date = decodeXml(tag(b, "pubDate") || tag(b, "published") || tag(b, "updated") || tag(b, "dc:date"));
    let iso = ""; const d = date ? new Date(date) : null;
    if (d && !Number.isNaN(d.getTime())) iso = d.toISOString();
    items.push({ title, url: url.trim(), date: iso });
  }
  return items;
}

// ─── Single-flight harvest ────────────────────────────────────────────────────
interface RssPost { title: string; url: string; date: string; source: string; lang: DocLang; pillar: string | null }
let harvestPromise: Promise<Record<string, RssPost[]>> | null = null;

async function fetchFeed(feed: Feed): Promise<Item[]> {
  try {
    const res = await fetch(feed.url, { headers: { "User-Agent": "Mozilla/5.0 FuturosPress/1.0", Accept: "application/rss+xml,application/xml,text/xml,*/*" }, signal: AbortSignal.timeout(15_000) });
    if (!res.ok) return [];
    return parseFeed(await res.text());
  } catch { return []; }
}

async function doHarvest(): Promise<Record<string, RssPost[]>> {
  let registry: Registry = {};
  try { registry = JSON.parse(await fs.readFile(FEEDS_PATH, "utf8")) as Registry; } catch { return {}; }
  const jobs: { iso3: string; feed: Feed }[] = [];
  for (const [iso3, feeds] of Object.entries(registry)) for (const feed of feeds) jobs.push({ iso3, feed });
  const byCountry: Record<string, RssPost[]> = {};
  await mapLimit(jobs, 8, async ({ iso3, feed }) => {
    const items = await fetchFeed(feed);
    const lang: DocLang = feed.lang === "pt" ? "pt" : feed.lang === "en" ? "en" : "es";
    const arr = (byCountry[iso3] ??= []);
    const seen = new Set(arr.map((p) => p.url));
    for (const it of items) {
      if (!it.url || seen.has(it.url)) continue;
      seen.add(it.url);
      arr.push({ title: it.title, url: it.url, date: it.date, source: feed.outlet, lang, pillar: classify(it.title) });
    }
  });
  const n = Object.values(byCountry).reduce((s, a) => s + a.length, 0);
  console.log(`[rss] harvested ${n} domestic headlines across ${Object.keys(byCountry).length} countries (${jobs.length} feeds)`);
  return byCountry;
}
function harvest(): Promise<Record<string, RssPost[]>> { return (harvestPromise ??= doHarvest()); }

export const rssPressProvider: SocialProvider = {
  key: "rss",
  enabled: () => true,
  fetch: async (q: DocumentQuery): Promise<SocialFetchResult> => {
    const all = await harvest();
    const items = (all[q.geography_id] ?? []).filter((p) => p.pillar === q.parameter);
    if (!items.length) return { posts: [] };
    const posts: SocialPost[] = items.map((p) => ({
      id: `rss-${sha1(normalizeUrl(p.url)).slice(0, 12)}`,
      platform: "rss",
      url: p.url,
      title: p.title,
      snippet: cleanSnippet(p.title),
      source: p.source,
      date: p.date,
      lang: p.lang,
      parameter: q.parameter,
      geography_id: q.geography_id,
    }));
    const volByDay = new Map<string, number>();
    for (const p of items) { const d = p.date ? p.date.slice(0, 10) : ""; if (d) volByDay.set(d, (volByDay.get(d) ?? 0) + 1); }
    const volSeries: DailyPoint[] = [...volByDay.entries()].sort().map(([date, value]) => ({ date, value }));
    return { posts, volSeries };
  },
};
