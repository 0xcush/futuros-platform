/**
 * Document providers — newspapers / search / RSS / official gazettes.
 *
 * Each `Provider` answers one (topic, country, window) `DocumentQuery` with
 * normalized `DocumentItem`s (snippet + link only). `makeDocumentAdapter`
 * (in lib.ts) fans a query across the enabled providers, merges + dedups + ranks.
 *
 * Free-first: gdelt / rss / gazette need no API key; exa is the keyed fallback.
 * Adding a provider = one object here + append to ALL_PROVIDERS + one
 * source-registry entry.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  type Provider, type DocumentItem, type DocumentQuery, type SourceTier, type DocLang,
  ISO3_TO_FIPS, fetchJson, fetchText, cleanSnippet, normalizeUrl, detectLang, sha1, sleep,
} from "./lib";
import { FEEDS_BY_COUNTRY, REGIONAL_FEEDS, OUTLET_TIER, type FeedDef } from "./feeds";

// ─── Per-parameter topic terms (drive GDELT/Exa queries + RSS keyword filter) ──

interface TermSet { es: string[]; pt: string[]; en: string[] }

const TOPIC_TERMS: Record<string, TermSet> = {
  salud: {
    es: ["sistema de salud", "cobertura sanitaria", "reforma sanitaria", "salud pública"],
    pt: ["sistema de saúde", "saúde pública", "cobertura de saúde", "SUS"],
    en: ["health system", "health care", "public health", "health reform"],
  },
  educacion: {
    es: ["reforma educativa", "cobertura escolar", "aprendizajes", "deserción escolar"],
    pt: ["educação básica", "rede escolar", "aprendizagem", "evasão escolar"],
    en: ["education reform", "school", "learning", "dropout"],
  },
  "trabajo-economia": {
    es: ["empleo formal", "informalidad laboral", "crecimiento económico", "desigualdad de ingresos"],
    pt: ["emprego formal", "informalidade", "crescimento econômico", "desigualdade de renda"],
    en: ["employment", "informal economy", "economic growth", "income inequality"],
  },
  seguridad: {
    es: ["seguridad ciudadana", "tasa de homicidios", "crimen organizado", "violencia"],
    pt: ["segurança pública", "taxa de homicídios", "crime organizado", "violência"],
    en: ["public safety", "homicide", "organized crime", "violence"],
  },
  "justicia-estado-derecho": {
    es: ["estado de derecho", "independencia judicial", "corrupción", "sistema de justicia"],
    pt: ["estado de direito", "independência judicial", "corrupção", "sistema de justiça"],
    en: ["rule of law", "judicial independence", "corruption", "justice system"],
  },
  "medio-ambiente-clima": {
    es: ["cambio climático", "deforestación", "energías renovables", "emisiones"],
    pt: ["mudança climática", "desmatamento", "energia renovável", "emissões"],
    en: ["climate change", "deforestation", "renewable energy", "emissions"],
  },
  infraestructura: {
    es: ["banda ancha", "conectividad digital", "infraestructura de transporte", "brecha digital"],
    pt: ["banda larga", "conectividade", "infraestrutura de transporte", "exclusão digital"],
    en: ["broadband", "digital connectivity", "transport infrastructure", "digital divide"],
  },
  "innovacion-soberania-tecnologica": {
    es: ["inteligencia artificial", "soberanía digital", "innovación tecnológica", "centro de datos"],
    pt: ["inteligência artificial", "soberania digital", "inovação tecnológica", "data center"],
    en: ["artificial intelligence", "digital sovereignty", "tech innovation", "data center"],
  },
  "cohesion-social-inclusion": {
    es: ["desigualdad social", "inclusión social", "pueblos indígenas", "brecha de género"],
    pt: ["desigualdade social", "inclusão social", "povos indígenas", "desigualdade de gênero"],
    en: ["social inequality", "social inclusion", "indigenous", "gender gap"],
  },
  "gobernanza-democratica": {
    es: ["democracia", "transparencia", "integridad electoral", "participación ciudadana"],
    pt: ["democracia", "transparência", "integridade eleitoral", "participação cidadã"],
    en: ["democracy", "transparency", "electoral integrity", "civic participation"],
  },
};

/** Extra topic terms for languages DocLang cannot express (HTI French, SUR Dutch). */
const TOPIC_TERMS_EXTRA: Record<string, Partial<Record<string, string[]>>> = {
  HTI: {
    salud: ["santé", "hôpital", "soins de santé"],
    educacion: ["éducation", "école", "scolaire"],
    "trabajo-economia": ["emploi", "économie", "chômage"],
    seguridad: ["sécurité", "violence", "crime"],
    "justicia-estado-derecho": ["justice", "corruption", "état de droit"],
    "medio-ambiente-clima": ["climat", "environnement", "déforestation"],
    infraestructura: ["infrastructure", "internet", "route"],
    "innovacion-soberania-tecnologica": ["intelligence artificielle", "technologie", "numérique"],
    "cohesion-social-inclusion": ["inégalité", "inclusion", "genre"],
    "gobernanza-democratica": ["démocratie", "élection", "transparence"],
  },
  SUR: {
    salud: ["gezondheid", "zorg", "ziekenhuis"],
    educacion: ["onderwijs", "school", "educatie"],
    "trabajo-economia": ["economie", "werkgelegenheid", "werkloosheid"],
    seguridad: ["veiligheid", "misdaad", "geweld"],
    "justicia-estado-derecho": ["rechtspraak", "corruptie", "justitie"],
    "medio-ambiente-clima": ["klimaat", "milieu", "ontbossing"],
    infraestructura: ["infrastructuur", "breedband", "transport"],
    "innovacion-soberania-tecnologica": ["kunstmatige intelligentie", "technologie", "digitaal"],
    "cohesion-social-inclusion": ["ongelijkheid", "inclusie", "gender"],
    "gobernanza-democratica": ["democratie", "verkiezing", "transparantie"],
  },
};

const EN_ISO3 = new Set(["JAM", "TTO", "GUY", "BLZ"]);
/** Multilingual presses — omit GDELT sourcelang so FR/NL/EN all land. */
const MULTI_LANG_ISO3 = new Set(["HTI", "SUR"]);

function termsFor(parameter: string, lang: DocLang, iso3?: string): string[] {
  const extra = iso3 ? TOPIC_TERMS_EXTRA[iso3]?.[parameter] : undefined;
  const t = TOPIC_TERMS[parameter];
  if (!t) return extra ?? [];
  const base = lang === "pt" ? t.pt : lang === "en" ? t.en : t.es;
  return extra?.length ? [...base, ...extra] : base;
}

/** Query language for topic terms / GDELT sourcelang. Caribbean EN ≠ Spanish. */
function langForCountry(iso3: string): DocLang {
  if (iso3 === "BRA") return "pt";
  if (EN_ISO3.has(iso3) || MULTI_LANG_ISO3.has(iso3)) return "en";
  return "es";
}

function gdeltSourceLang(iso3: string, lang: DocLang): string | null {
  if (MULTI_LANG_ISO3.has(iso3)) return null;
  if (lang === "pt") return "portuguese";
  if (lang === "en") return "english";
  return "spanish";
}

// National feeds live in national-feeds.json (also used by social-rss). feeds.ts
// only covers a subset of media markets — without this merge, gap countries never
// see their live RSS and the corpus-preserving floor leaves July cells forever.
const NATIONAL_FEEDS_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), "national-feeds.json");
type NationalFeedRow = { outlet: string; url: string; lang?: string };
let _nationalFeeds: Record<string, FeedDef[]> | null = null;
function loadNationalFeeds(): Record<string, FeedDef[]> {
  if (_nationalFeeds) return _nationalFeeds;
  const out: Record<string, FeedDef[]> = {};
  try {
    const raw = JSON.parse(fs.readFileSync(NATIONAL_FEEDS_PATH, "utf8")) as Record<string, NationalFeedRow[]>;
    for (const [iso3, rows] of Object.entries(raw)) {
      out[iso3] = (rows ?? []).map((r) => ({
        url: r.url,
        name: r.outlet,
        tier: (/\.(gob|gov)\./i.test(r.url) || /\.(gob|gov)\//i.test(r.url) ? "primary" : "secondary") as SourceTier,
        lang: (r.lang === "pt" || r.lang === "en" || r.lang === "es" ? r.lang : r.lang === "fr" || r.lang === "nl" ? "en" : "es") as DocLang,
      }));
    }
  } catch { /* fall through to feeds.ts only */ }
  _nationalFeeds = out;
  return out;
}

function feedsForCountry(iso3: string): FeedDef[] {
  const fromJson = loadNationalFeeds()[iso3] ?? [];
  const fromTs = FEEDS_BY_COUNTRY[iso3] ?? [];
  if (!fromJson.length) return fromTs;
  if (!fromTs.length) return fromJson;
  // Prefer the live-validated JSON set; append any feeds.ts URLs not already listed.
  const seen = new Set(fromJson.map((f) => f.url));
  return [...fromJson, ...fromTs.filter((f) => !seen.has(f.url))];
}

// ─── Shared helpers ──────────────────────────────────────────────────────────

function hostnameOf(url: string): string {
  try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; }
}

/** Domain → tier. Official `.gob`/`.gov` → primary; known outlets via OUTLET_TIER. */
function tierForUrl(url: string): SourceTier {
  const h = hostnameOf(url);
  if (!h) return "secondary";
  if (/(^|\.)(gob|gov)\.[a-z]{2,3}$/.test(h) || /\.(gob|gov)$/.test(h) || h.includes(".gov.") || h.includes(".gob.")) {
    return "primary";
  }
  for (const [dom, tier] of Object.entries(OUTLET_TIER)) {
    if (h === dom || h.endsWith("." + dom)) return tier;
  }
  return "secondary";
}

function mkItem(args: {
  provider: string;
  url: string;
  title: string;
  source: string;
  tier: SourceTier;
  date: string;
  snippet: string;
  q: DocumentQuery;
  lang: DocLang;
}): DocumentItem {
  return {
    id: `${args.provider}-${sha1(normalizeUrl(args.url)).slice(0, 12)}`,
    title: args.title.trim(),
    source: args.source,
    source_tier: args.tier,
    provider: args.provider,
    date: args.date,
    snippet: cleanSnippet(args.snippet),
    url: args.url,
    parameter: args.q.parameter,
    geography_id: args.q.geography_id,
    lang: args.lang,
  };
}

/** Accent/case-insensitive substring match for keyword filtering. */
function fold(s: string): string {
  return (s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
}
function matchesAnyTerm(text: string, terms: string[]): boolean {
  const f = fold(text);
  return terms.some((t) => f.includes(fold(t)));
}

function isoDaysAgo(daysBack: number): Date {
  return new Date(Date.now() - daysBack * 24 * 60 * 60 * 1000);
}

// ─── Minimal RSS / Atom parser (no XML dependency) ────────────────────────────

interface FeedItem { title: string; link: string; date: string; desc: string }

function decodeEntities(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function pickTag(block: string, tag: string): string {
  const re = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`, "i");
  const m = block.match(re);
  return m ? decodeEntities(m[1]) : "";
}

function parseFeedItems(xml: string): FeedItem[] {
  const out: FeedItem[] = [];
  const blocks = xml.match(/<(item|entry)\b[\s\S]*?<\/\1>/gi) ?? [];
  for (const b of blocks) {
    const title = pickTag(b, "title");
    let link = pickTag(b, "link");
    if (!link) {
      // Atom: <link href="..."/>. Prefer rel="alternate" or no rel.
      const m =
        b.match(/<link[^>]*rel=["']alternate["'][^>]*href=["']([^"']+)["']/i) ??
        b.match(/<link[^>]*href=["']([^"']+)["']/i);
      link = m?.[1] ?? "";
    }
    const date =
      pickTag(b, "pubDate") || pickTag(b, "published") || pickTag(b, "updated") || pickTag(b, "dc:date");
    const desc = pickTag(b, "description") || pickTag(b, "summary") || pickTag(b, "content");
    if (title && link) out.push({ title, link, date, desc });
  }
  return out;
}

function toIso(dateStr: string): string {
  if (!dateStr) return "";
  const d = new Date(dateStr);
  return Number.isNaN(d.getTime()) ? "" : d.toISOString();
}

// ─── Provider: GDELT 2.0 DOC API (free, no key, all-25, multilingual) ─────────
//
// GDELT rate-limits hard (~1 req / few seconds per IP → 429). We serialize all
// GDELT calls through a single queue with a minimum gap so it contributes
// breadth without dominating runtime; a 429 still degrades cleanly to [].
// Default 1800ms; shared GitHub-Actions IPs often need the same 6s politeness
// as social-ingest.yml (set GDELT_DOC_GAP_MS). Never go faster than 1800.

const GDELT_MIN_GAP_MS = Math.max(1800, Number(process.env.GDELT_DOC_GAP_MS ?? 1800) || 1800);
let gdeltLastAt = 0;
let gdeltQueue: Promise<unknown> = Promise.resolve();
function gdeltSchedule<T>(fn: () => Promise<T>): Promise<T> {
  const run = gdeltQueue.then(async () => {
    const wait = Math.max(0, gdeltLastAt + GDELT_MIN_GAP_MS - Date.now());
    if (wait) await sleep(wait);
    gdeltLastAt = Date.now();
    return fn();
  });
  gdeltQueue = run.then(() => undefined, () => undefined);
  return run;
}

const gdeltProvider: Provider = {
  key: "gdelt",
  tierFor: tierForUrl,
  // GDELT_DOC_ENABLED=0 skips the DOC API (shared cloud IPs 429 even at 1.8s;
  // the scheduled docs tier keeps it on with GDELT_DOC_GAP_MS=6000).
  enabled: () => process.env.GDELT_DOC_ENABLED !== "0",
  fetch: async (q) => {
    const fips = ISO3_TO_FIPS[q.geography_id];
    if (!fips) return [];
    const lang = langForCountry(q.geography_id);
    const terms = termsFor(q.parameter, lang, q.geography_id);
    if (!terms.length) return [];
    const sourcelang = gdeltSourceLang(q.geography_id, lang);
    const orGroup = `(${terms.map((t) => `"${t}"`).join(" OR ")})`;
    const query = sourcelang
      ? `${orGroup} sourcecountry:${fips} sourcelang:${sourcelang}`
      : `${orGroup} sourcecountry:${fips}`;
    const timespan = `${Math.min(Math.max(q.daysBack, 1), 90)}d`;
    const url =
      `https://api.gdeltproject.org/api/v2/doc/doc?query=${encodeURIComponent(query)}` +
      `&mode=ArtList&maxrecords=75&sort=DateDesc&timespan=${timespan}&format=json`;
    const json = await gdeltSchedule(() => fetchJson<{ articles?: any[] }>(url, { timeoutMs: 45_000 }));
    if (!json?.articles?.length) return [];
    const items: DocumentItem[] = [];
    for (const a of json.articles) {
      const u = String(a.url || "");
      if (!u) continue;
      const seen = String(a.seendate || ""); // 20260601T120000Z
      const iso = /^\d{8}T\d{6}Z$/.test(seen)
        ? `${seen.slice(0, 4)}-${seen.slice(4, 6)}-${seen.slice(6, 8)}T${seen.slice(9, 11)}:${seen.slice(11, 13)}:${seen.slice(13, 15)}.000Z`
        : "";
      const docLang: DocLang =
        /portug/i.test(String(a.language)) ? "pt" : /english/i.test(String(a.language)) ? "en" : "es";
      items.push(
        mkItem({
          provider: "gdelt",
          url: u,
          title: String(a.title || ""),
          source: String(a.domain || hostnameOf(u) || "GDELT"),
          tier: tierForUrl(u),
          date: iso,
          snippet: String(a.title || ""), // GDELT ArtList gives no body — headline only
          q,
          lang: docLang,
        }),
      );
    }
    return items;
  },
};

// ─── Provider: Exa neural search (keyed fallback) ─────────────────────────────

interface ExaResult {
  id: string; title: string; url: string; publishedDate?: string;
  text?: string; highlights?: string[]; score?: number;
}

// Exa enforces a per-key rate limit (HTTP 429). The provider had no key-level
// concurrency or retry, so a full 250-cell pass tripped the limit and silently
// dropped ~half the cells to [] (the `!res.ok → []` path). We cap concurrent
// Exa calls and retry 429/5xx with exponential backoff so a single pass reaches
// full coverage instead of needing multiple best-of passes. Tunables via env.
const EXA_MAX_CONCURRENT = Math.max(1, Number(process.env.EXA_MAX_CONCURRENT ?? 4));
const EXA_MAX_RETRIES = Math.max(0, Number(process.env.EXA_MAX_RETRIES ?? 3));
// Pace request STARTS so we stay under Exa's rate limit and rarely 429 in the
// first place (cheaper than 429-then-backoff). And bound every wait: a 429 can
// carry a large Retry-After, and honoring it unbounded under a 250-cell sweep
// serialized the whole run (~37 min observed). Cap waits so worst-case per cell
// is a few retries × a few seconds, not minutes.
const EXA_MIN_GAP_MS = Math.max(0, Number(process.env.EXA_MIN_GAP_MS ?? 150));
const EXA_MAX_WAIT_MS = Math.max(500, Number(process.env.EXA_MAX_WAIT_MS ?? 6000));
let exaActive = 0;
let exaLastStart = 0;
const exaWaiters: Array<() => void> = [];
async function exaAcquire(): Promise<void> {
  if (exaActive >= EXA_MAX_CONCURRENT) await new Promise<void>((r) => exaWaiters.push(r));
  exaActive++;
  const gap = exaLastStart + EXA_MIN_GAP_MS - Date.now();
  if (gap > 0) await sleep(gap);
  exaLastStart = Date.now();
}
function exaRelease(): void {
  exaActive = Math.max(0, exaActive - 1);
  exaWaiters.shift()?.();
}
/** POST to Exa with a paced concurrency cap + bounded backoff on 429/5xx. Returns null on give-up. */
async function exaSearch(key: string, body: unknown): Promise<{ results?: ExaResult[] } | null> {
  await exaAcquire();
  try {
    for (let attempt = 0; attempt <= EXA_MAX_RETRIES; attempt++) {
      let res: Response;
      try {
        res = await fetch("https://api.exa.ai/search", {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-api-key": key },
          body: JSON.stringify(body),
        });
      } catch {
        if (attempt === EXA_MAX_RETRIES) return null;
        await sleep(Math.min(400 * 2 ** attempt, EXA_MAX_WAIT_MS));
        continue;
      }
      if (res.ok) return (await res.json()) as { results?: ExaResult[] };
      // 429 (rate limit) and 5xx (transient) are retryable; honor Retry-After but
      // bounded by EXA_MAX_WAIT_MS so one slow header can't stall the sweep.
      if ((res.status === 429 || res.status >= 500) && attempt < EXA_MAX_RETRIES) {
        const ra = Number(res.headers.get("retry-after"));
        const wait = Number.isFinite(ra) && ra > 0 ? ra * 1000 : 600 * 2 ** attempt;
        await sleep(Math.min(wait, EXA_MAX_WAIT_MS));
        continue;
      }
      return null; // non-retryable (4xx other than 429) or retries exhausted
    }
    return null;
  } finally {
    exaRelease();
  }
}

const exaProvider: Provider = {
  key: "exa",
  tierFor: tierForUrl,
  enabled: () => !!process.env.EXA_API_KEY,
  fetch: async (q) => {
    const key = process.env.EXA_API_KEY;
    if (!key) return [];
    const lang = langForCountry(q.geography_id);
    const terms = termsFor(q.parameter, lang, q.geography_id);
    const country = q.country_en || q.country_es;
    const query = `${country}: ${terms.join(", ")}`;
    const startPublishedDate = isoDaysAgo(q.daysBack).toISOString();
    const body = {
      query,
      numResults: 6,
      type: "neural",
      contents: { highlights: { numSentences: 2, highlightsPerUrl: 2 }, summary: { query } },
      startPublishedDate,
      livecrawl: "fallback",
    };
    const json = await exaSearch(key, body);
    if (!json) return [];
    const results: ExaResult[] = json.results ?? [];
    return results
      .filter((r) => r.url)
      .map((r) => {
        const snippet = r.highlights?.length ? r.highlights.join(" … ") : (r.text ?? "").slice(0, 240);
        return mkItem({
          provider: "exa",
          url: r.url,
          title: r.title || hostnameOf(r.url),
          source: hostnameOf(r.url) || "Exa",
          tier: tierForUrl(r.url),
          date: r.publishedDate ?? "",
          snippet,
          q,
          lang: detectLang(`${r.title ?? ""} ${snippet}`, lang),
        });
      });
  },
};

// ─── Provider: curated RSS / Atom national-daily & gov feeds (free) ───────────

// Each feed URL is identical across every (param × country) cell that references
// it — without caching, a country's feeds get re-fetched once per pillar (~8×),
// and every fetch waited up to 30s on a dead feed SEQUENTIALLY, which dominated
// a full-corpus run (~37 min). Cache the in-flight promise per URL so the whole
// run fetches each feed at most once, and shorten the timeout so a dead feed
// fails fast. The cached XML is reused; only the per-cell term-matching differs.
const rssFeedCache = new Map<string, Promise<string>>();
// Trinidad Express / Arc search feeds regularly need >8s on cold fetch; 15s
// keeps gap-country national feeds from timing out into the preserve floor.
const RSS_TIMEOUT_MS = Math.max(1000, Number(process.env.RSS_TIMEOUT_MS ?? 15_000));
function fetchFeedCached(url: string): Promise<string> {
  let p = rssFeedCache.get(url);
  if (!p) {
    p = fetchText(url, { timeoutMs: RSS_TIMEOUT_MS }).then((x) => x ?? "").catch(() => "");
    rssFeedCache.set(url, p);
  }
  return p;
}

const rssProvider: Provider = {
  key: "rss",
  tierFor: tierForUrl,
  enabled: () => true,
  fetch: async (q) => {
    const lang = langForCountry(q.geography_id);
    const terms = termsFor(q.parameter, lang, q.geography_id);
    if (!terms.length) return [];
    const since = isoDaysAgo(q.daysBack).getTime();
    const national = feedsForCountry(q.geography_id);
    const regional = REGIONAL_FEEDS;
    const out: DocumentItem[] = [];

    // Warm all feeds for this cell in parallel (cache dedups across cells), so one
    // slow feed no longer blocks the rest of the cell's feeds behind it.
    await Promise.all([...national, ...regional].map((f) => fetchFeedCached(f.url)));
    for (const feed of [...national, ...regional]) {
      const xml = await fetchFeedCached(feed.url);
      if (!xml) continue;
      const isRegional = regional.includes(feed);
      let kept = 0;
      for (const it of parseFeedItems(xml)) {
        if (kept >= 8) break;
        const iso = toIso(it.date);
        if (iso && new Date(iso).getTime() < since) continue;
        const hay = `${it.title} ${it.desc}`;
        // National feeds are already country-curated — keep recent items even when
        // headlines don't hit the pillar phrase list (EN/FR/NL presses never match
        // Spanish stems; general dailies rarely use methodology jargon). Soft
        // (no-term) national hits are capped at 3/feed; term hits keep the full 8.
        if (isRegional) {
          if (!matchesAnyTerm(hay, terms)) continue;
          if (!matchesAnyTerm(hay, [q.country_es, q.country_en])) continue;
        } else {
          const termHit = matchesAnyTerm(hay, terms);
          if (!termHit && kept >= 3) continue;
        }
        out.push(
          mkItem({
            provider: "rss",
            url: it.link,
            title: it.title,
            source: feed.name,
            tier: feed.tier,
            date: iso,
            snippet: it.desc || it.title,
            q,
            lang: feed.lang,
          }),
        );
        kept++;
      }
    }
    return out;
  },
};

// ─── Provider: official gazettes (Querido Diário — BRA) ───────────────────────
//
// Wired but dormant by default: as of 2026-06 the Querido Diário API sits behind
// Cloudflare bot-protection and returns 403 to headless clients (verified with
// both the default and a browser UA). Enable with FUTUROS_ENABLE_GAZETTE=1 once
// an access path (allowlisted key / proxy) exists; the adapter then picks it up
// with no other change. Degrades to [] when disabled or blocked.

const gazetteProvider: Provider = {
  key: "gazette",
  tierFor: () => "primary",
  enabled: () => process.env.FUTUROS_ENABLE_GAZETTE === "1",
  fetch: async (q) => {
    // First-wave coverage: Brazil's Querido Diário (municipal official gazettes).
    if (q.geography_id !== "BRA") return [];
    const terms = termsFor(q.parameter, "pt", "BRA");
    if (!terms.length) return [];
    const since = isoDaysAgo(q.daysBack).toISOString().slice(0, 10); // YYYY-MM-DD
    const querystring = terms.join(" ");
    const url =
      `https://queridodiario.ok.org.br/api/gazettes?querystring=${encodeURIComponent(querystring)}` +
      `&published_since=${since}&size=8&sort_by=relevance&excerpt_size=240&number_of_excerpts=1`;
    const json = await fetchJson<{ gazettes?: any[] }>(url, { timeoutMs: 40_000 });
    if (!json?.gazettes?.length) return [];
    const items: DocumentItem[] = [];
    for (const g of json.gazettes) {
      const u = String(g.url || g.txt_url || "");
      if (!u) continue;
      const territory = String(g.territory_name || "");
      const date = String(g.date || "");
      const iso = date ? toIso(date) : "";
      const excerpt = Array.isArray(g.excerpts) && g.excerpts.length ? String(g.excerpts[0]) : "";
      items.push(
        mkItem({
          provider: "gazette",
          url: u,
          title: `Diário Oficial — ${territory}${date ? ` (${date})` : ""}`,
          source: "Querido Diário",
          tier: "primary",
          date: iso,
          snippet: excerpt || `Diário oficial municipal de ${territory}.`,
          q,
          lang: "pt",
        }),
      );
    }
    return items;
  },
};

export const ALL_PROVIDERS: Provider[] = [
  gdeltProvider,
  rssProvider,
  gazetteProvider,
  exaProvider,
];
