/**
 * bake-trends.ts — the social-trend detection spine.
 *
 * For each (pillar × country) it fans the enabled social providers, merges their
 * posts + daily volume + daily tone + geo mentions, then derives a trend cell:
 *   - total volume + velocity (z-score spike) from the daily volume series
 *   - mean sentiment from the daily tone series (gdelt_tone), method-tagged
 *   - emerging TOPICS via deterministic salient-phrase clustering over post titles
 *     (free, default); `--llm` upgrades naming + translation + per-topic sentiment
 *   - an ADM1 (state) breakdown: posts whose title/snippet names a state/capital
 * It writes per-cell TrendData (public/data/social-trends/<pillar>__<ISO3>.json), a
 * per-country SocialRollup (public/data/social/<ISO3>.json), and a global index
 * (public/data/social-trends/_index.json).
 *
 * Honesty: figures are derived aggregates over cited sample posts; sentiment is
 * method-tagged; per-state volume counts posts that NAME the state (not geo-coded).
 * Failure-isolated per provider/cell; an empty cell is skipped, never faked.
 *
 * Usage (invoked by ingest-social.ts; can run standalone):
 *   bun run scripts/bake-trends.ts --countries=MEX,BRA --days-back=14
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { type DocumentQuery, mapLimit } from "./sources/lib";
import {
  ALL_SOCIAL_PROVIDERS, tallyAdm1,
  type SocialPost, type SocialFetchResult, type DailyPoint, type DailyTone,
} from "./sources/social";
import type {
  TrendData, TrendTopic, TrendDailyPoint, TrendAdm1Cell, TrendDirection,
  TrendSamplePost, SentimentMethod, SocialRollup, SocialPillarCell,
  TrendsIndex, TrendsIndexEntry,
} from "../src/types/trends";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const OUT = path.join(ROOT, "public", "data");

interface Param { slug: string; name_es: string }
interface Geo { iso_code: string; name_es: string; name_en?: string; level: string }

async function readJson<T>(p: string): Promise<T> {
  return JSON.parse(await fs.readFile(p, "utf8")) as T;
}

// ─── Topic extraction (deterministic salient-phrase clustering) ───────────────

const STOPWORDS = new Set([
  // es
  "de", "la", "el", "en", "y", "a", "los", "las", "del", "un", "una", "por", "con",
  "para", "que", "se", "su", "al", "lo", "como", "más", "o", "este", "esta", "entre",
  "sus", "le", "ya", "no", "sí", "ha", "han", "es", "son", "fue", "será", "sobre",
  "tras", "ante", "desde", "hasta", "muy", "también", "pero", "sin", "ser", "hay",
  // pt
  "do", "da", "dos", "das", "em", "para", "com", "que", "uma", "um", "os", "as", "no",
  "na", "nos", "nas", "ao", "aos", "pelo", "pela", "são", "foi", "será", "mais", "sobre",
  // en
  "the", "of", "in", "and", "to", "for", "with", "on", "at", "by", "from", "as", "is",
  "are", "was", "will", "be", "this", "that", "an", "a", "its", "after", "over", "amid",
  // English headline filler (junk-topic suppression — "here's why", "what to know")
  "here", "why", "what", "how", "when", "who", "says", "say", "could", "would", "should",
  "amid", "reportedly", "know", "than", "into", "out", "up", "down", "off", "you", "your",
  // generic news noise
  "tras", "según", "dice", "afirma", "asegura", "anuncia", "video", "fotos", "opinión",
  "editorial", "nota", "noticia", "noticias", "hoy", "ayer", "nuevo", "nueva",
]);

function foldText(s: string): string {
  return (s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
}

/** Tokenize a title into folded word tokens (accent-stripped, lowercase). */
function tokens(title: string): string[] {
  return foldText(title)
    .replace(/[^a-z0-9áéíóúñ\s]/gi, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOPWORDS.has(w) && !/^\d+$/.test(w));
}

/** Capitalized entity runs from the ORIGINAL title (people / places / orgs). */
function entityRuns(title: string): string[] {
  const runs: string[] = [];
  const words = (title || "").split(/\s+/);
  let cur: string[] = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const isCap = /^[A-ZÁÉÍÓÚÑ][\wáéíóúñ.'-]*$/.test(w) && !(i === 0 && /^[A-ZÁÉÍÓÚÑ]/.test(w) === false);
    // Treat a leading capital as part of a run only if it's not a lone first word.
    if (/^[A-ZÁÉÍÓÚÑ]/.test(w) && w.length > 2) cur.push(w.replace(/[.,;:]+$/, ""));
    else { if (cur.length >= 2) runs.push(cur.join(" ")); cur = []; }
  }
  if (cur.length >= 2) runs.push(cur.join(" "));
  return runs;
}

interface Candidate { phrase: string; keys: string[]; df: number; postIdx: Set<number> }

/**
 * Cluster posts into topics by salient phrases. Candidates = bigrams/trigrams of
 * non-stopword tokens + capitalized entity runs; ranked by document frequency
 * (distinct posts). Excludes the pillar's own query terms so topics are MORE
 * specific than the query. Returns up to `max` topics, each with its matching posts.
 */
function clusterTopics(posts: SocialPost[], queryTerms: string[], max: number): {
  topics: { phrase: string; keywords: string[]; postIdx: number[] }[];
} {
  const exclude = new Set(queryTerms.flatMap((t) => tokens(t)));
  const cand = new Map<string, Candidate>();

  const add = (phrase: string, keys: string[], i: number) => {
    if (!keys.length) return;
    const id = keys.join(" ");
    if (!id || keys.every((k) => exclude.has(k))) return; // pure query-echo
    let c = cand.get(id);
    if (!c) { c = { phrase, keys, df: 0, postIdx: new Set() }; cand.set(id, c); }
    if (!c.postIdx.has(i)) { c.postIdx.add(i); c.df++; }
  };

  posts.forEach((p, i) => {
    // GKG posts carry `topicText` (real headline + GDELT-extracted entity names),
    // a richer clustering signal than a bare title; fall back to title otherwise.
    const text = p.topicText && p.topicText.length ? p.topicText : p.title;
    const toks = tokens(text);
    for (let j = 0; j < toks.length - 1; j++) {
      add(`${toks[j]} ${toks[j + 1]}`, [toks[j], toks[j + 1]], i);
      if (j < toks.length - 2) add(`${toks[j]} ${toks[j + 1]} ${toks[j + 2]}`, [toks[j], toks[j + 1], toks[j + 2]], i);
    }
    for (const run of entityRuns(text)) {
      const keys = tokens(run);
      if (keys.length >= 1) add(run, keys, i);
    }
  });

  // Rank by df, prefer longer phrases on ties. Drop singletons (df<2).
  const ranked = [...cand.values()]
    .filter((c) => c.df >= 2)
    .sort((a, b) => b.df - a.df || b.keys.length - a.keys.length);

  // Greedy de-overlap: skip a candidate that shares >60% of its posts with an
  // already-chosen topic (keeps topics distinct).
  const chosen: Candidate[] = [];
  for (const c of ranked) {
    if (chosen.length >= max) break;
    const overlap = chosen.some((ch) => {
      let inter = 0;
      for (const idx of c.postIdx) if (ch.postIdx.has(idx)) inter++;
      return inter / c.postIdx.size > 0.6;
    });
    if (!overlap) chosen.push(c);
  }

  return {
    topics: chosen.map((c) => ({
      phrase: titleCase(c.phrase),
      keywords: c.keys,
      postIdx: [...c.postIdx],
    })),
  };
}

function titleCase(s: string): string {
  return s.replace(/\b([a-záéíóúñ])/g, (m) => m.toUpperCase());
}

// ─── Series math ──────────────────────────────────────────────────────────────

/** Sum daily volume series across providers into one ascending series. */
function mergeVolume(seriesList: (DailyPoint[] | undefined)[]): DailyPoint[] {
  const byDay = new Map<string, number>();
  for (const s of seriesList) for (const p of s ?? []) byDay.set(p.date, (byDay.get(p.date) ?? 0) + p.value);
  return [...byDay.entries()].sort().map(([date, value]) => ({ date, value }));
}

/** Average daily tone across providers (most cells have only GDELT). */
function mergeTone(seriesList: (DailyTone[] | undefined)[]): Map<string, number> {
  const acc = new Map<string, { sum: number; n: number }>();
  for (const s of seriesList) for (const p of s ?? []) {
    const a = acc.get(p.date) ?? { sum: 0, n: 0 };
    a.sum += p.tone; a.n++; acc.set(p.date, a);
  }
  return new Map([...acc.entries()].map(([d, a]) => [d, a.sum / a.n]));
}

/** z-score of recent volume vs trailing baseline → spike signal. */
function velocityOf(vol: DailyPoint[]): number {
  if (vol.length < 4) return 0;
  const recentN = Math.max(1, Math.min(3, Math.floor(vol.length / 3)));
  const recent = vol.slice(-recentN);
  const base = vol.slice(0, -recentN);
  if (base.length < 2) return 0;
  const mean = base.reduce((a, p) => a + p.value, 0) / base.length;
  const variance = base.reduce((a, p) => a + (p.value - mean) ** 2, 0) / base.length;
  const std = Math.sqrt(variance);
  const recentMean = recent.reduce((a, p) => a + p.value, 0) / recent.length;
  const z = std > 0 ? (recentMean - mean) / std : (recentMean > mean ? 1 : 0);
  return Math.max(-5, Math.min(5, +z.toFixed(2)));
}

function directionOf(velocity: number): TrendDirection {
  return velocity >= 1 ? "rising" : velocity <= -1 ? "falling" : "flat";
}

/** Topic direction: matching-post count in recent half vs older half by date. */
function topicDirection(posts: SocialPost[], idx: number[]): TrendDirection {
  const dated = idx.map((i) => posts[i]).filter((p) => p.date).map((p) => p.date).sort();
  if (dated.length < 4) return "flat";
  const mid = dated[Math.floor(dated.length / 2)];
  let recent = 0, older = 0;
  for (const d of dated) (d >= mid ? recent++ : older++);
  if (recent > older * 1.3) return "rising";
  if (recent < older * 0.7) return "falling";
  return "flat";
}

function meanRecentTone(toneByDay: Map<string, number>, days: number): number | null {
  const entries = [...toneByDay.entries()].sort();
  if (!entries.length) return null;
  const recent = entries.slice(-days);
  return +(recent.reduce((a, [, t]) => a + t, 0) / recent.length).toFixed(3);
}

// ─── Per-cell bake ────────────────────────────────────────────────────────────

const PILLAR_LABELS_EN: Record<string, string> = {
  salud: "Health", educacion: "Education", "trabajo-economia": "Work & economy",
  seguridad: "Security", "justicia-estado-derecho": "Justice & rule of law",
  "medio-ambiente-clima": "Environment & climate", infraestructura: "Infrastructure",
  "innovacion-soberania-tecnologica": "Innovation & tech sovereignty",
  "cohesion-social-inclusion": "Social cohesion & inclusion",
  "gobernanza-democratica": "Democratic governance",
};

function toSample(p: SocialPost): TrendSamplePost {
  return { url: p.url, title: p.title, source: p.source, date: p.date, platform: p.platform, lang: p.lang, score: p.score };
}

// ─── Local-source preference (fixes wrong-geo: US/foreign news that merely mentions
// a country was crowding out domestic coverage — e.g. US "Temporary Protected Status"
// dominating HND/HTI, "Panama City" being Florida). Prefer posts from the country's
// national ccTLD; fall back to all posts only when local coverage is too thin. ──────
const CCTLD_BY_ISO3: Record<string, string> = {
  ARG: "ar", BLZ: "bz", BOL: "bo", BRA: "br", CHL: "cl", COL: "co", CRI: "cr", CUB: "cu",
  DOM: "do", ECU: "ec", SLV: "sv", GTM: "gt", GUY: "gy", HTI: "ht", HND: "hn", JAM: "jm",
  MEX: "mx", NIC: "ni", PAN: "pa", PRY: "py", PER: "pe", SUR: "sr", TTO: "tt", URY: "uy", VEN: "ve",
};
function isLocalSource(domain: string, iso3: string): boolean {
  const cc = CCTLD_BY_ISO3[iso3];
  if (!cc) return false;
  const d = (domain || "").toLowerCase();
  return d.endsWith(`.${cc}`) || d.includes(`.com.${cc}`) || d.includes(`.co.${cc}`);
}

// Reject masthead / outlet-name / country-name topics ("Jamaica Observer", "Dominican
// Today", "News Belize") and garbled 2-word labels — they aren't civic conversation.
const OUTLET_WORDS = new Set([
  "news", "today", "observer", "guardian", "times", "post", "herald", "tribune", "diario",
  "prensa", "noticias", "journal", "gazette", "mail", "express", "star", "sun", "report",
  "daily", "chronicle", "bulletin", "wire", "press", "media", "online", "digital", "portal",
  "newspaper", "newsroom", "headlines", "breaking", "livenews", "newsday", "inquirer",
]);
function isJunkTopicLabel(label: string, keywords: string[]): boolean {
  const toks = (label || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").split(/\s+/).filter(Boolean);
  if (toks.length < 2) return true;                    // single-word labels are too generic
  if (toks.some((t) => OUTLET_WORDS.has(t))) return true; // masthead artifact
  return false;
}

const MS_DAY = 86_400_000;

function bakeCell(
  q: DocumentQuery,
  results: SocialFetchResult[],
  queryTerms: string[],
  windowDays: number,
): TrendData | null {
  const posts = results.flatMap((r) => r.posts);
  let vol = mergeVolume(results.map((r) => r.volSeries));
  const toneByDay = mergeTone(results.map((r) => r.toneSeries));

  // If no provider volume series came back (e.g. GDELT TimelineVolRaw throttled),
  // derive a daily volume from the posts so velocity + series still render.
  if (!vol.reduce((a, p) => a + p.value, 0) && posts.length) {
    const byDay = new Map<string, number>();
    for (const p of posts) { const d = p.date ? p.date.slice(0, 10) : ""; if (d) byDay.set(d, (byDay.get(d) ?? 0) + 1); }
    vol = [...byDay.entries()].sort().map(([date, value]) => ({ date, value }));
  }

  // Clamp every series to the declared window: drop any daily point older than
  // windowDays before today so a stray out-of-window observation (e.g. a lone
  // year-old date returned by a provider) can't silently inflate volume/velocity
  // or push the sparkline outside its stated window_days.
  const cutoff = new Date(Date.now() - windowDays * MS_DAY).toISOString().slice(0, 10);
  vol = vol.filter((p) => p.date >= cutoff);
  for (const d of [...toneByDay.keys()]) if (d < cutoff) toneByDay.delete(d);

  // A cell is meaningful if it has posts OR a real volume series.
  const totalVolume = vol.reduce((a, p) => a + p.value, 0) || posts.length;
  if (!posts.length && totalVolume === 0) return null;

  const contributing = [...new Set(
    results.flatMap((r, i) => (r.posts.length || (r.volSeries?.length ?? 0)) ? [ALL_SOCIAL_PROVIDERS[i]?.key].filter(Boolean) as string[] : []),
  )];

  const series: TrendDailyPoint[] = vol.map((p) => ({
    date: p.date, volume: p.value, tone: toneByDay.has(p.date) ? +toneByDay.get(p.date)!.toFixed(3) : null,
  }));
  // include tone-only days that had no volume bucket (rare)
  for (const [date, tone] of toneByDay) {
    if (!series.some((s) => s.date === date)) series.push({ date, volume: 0, tone: +tone.toFixed(3) });
  }
  series.sort((a, b) => a.date.localeCompare(b.date));

  const velocity = velocityOf(vol);
  const meanSentiment = meanRecentTone(toneByDay, 7);
  const sentimentMethod: SentimentMethod = meanSentiment == null ? null : "gdelt_tone";

  // Topics.
  // Exclude the country's own name/demonym from topic candidates — "Costa Rica" is
  // not "what people are talking about", it's just the country (and would otherwise
  // dominate low-volume cells).
  // Topics come ONLY from domestic (local-ccTLD) sources — no foreign fallback. Foreign
  // outlets that name-drop a country (US immigration news, "Panama City, Florida", etc.)
  // were producing wrong-geo garbage. Better to show fewer/no press topics than wrong
  // ones; the civic + attention layers carry countries with thin local press coverage.
  const topicPosts = posts.filter((p) => p.platform === "rss" || isLocalSource(p.source, q.geography_id));

  const { topics: rawTopics0 } = clusterTopics(topicPosts, [...queryTerms, q.country_es, q.country_en], 10);
  // Drop commercial-PR/spam phrases + masthead/outlet-name/country-name/garbled labels.
  const NOISE = /\b(launches?|announces?|unveils?|ordering system|coupon|discount|for sale|nasdaq|\bipo\b|shares? (rise|fall|up|down)|stock (rise|fall|market)|press release|new secure|online ordering|minerals? (ltd|inc|corp)|sponsored|advertorial)\b/i;
  const rawTopics = rawTopics0.filter((t) => !NOISE.test(t.phrase) && !isJunkTopicLabel(t.phrase, t.keywords)).slice(0, 6);
  const topics: TrendTopic[] = rawTopics.map((t) => {
    const tposts = t.postIdx.map((i) => posts[i]);
    const tplat = [...new Set(tposts.map((p) => p.platform))];
    const samples = tposts
      .slice()
      .sort((a, b) => (b.score ?? 0) - (a.score ?? 0) || (b.date || "").localeCompare(a.date || ""))
      .slice(0, 4)
      .map(toSample);
    return {
      id: `topic-${q.parameter}-${q.geography_id}-${t.keywords.join("-").slice(0, 40)}`.toLowerCase(),
      label_es: t.phrase,
      label_en: t.phrase, // deterministic mode: no translation (LLM pass fills label_en)
      keywords: t.keywords,
      volume: t.postIdx.length,
      trend: topicDirection(posts, t.postIdx),
      sentiment: null,
      sentiment_method: null,
      platforms: tplat,
      sample_posts: samples,
    };
  });

  // ADM1 breakdown: posts whose title/snippet names a state or its capital.
  const tally = tallyAdm1(q.geography_id, q.country_es, posts);
  const adm1Total = tally.reduce((a, c) => a + c.volume, 0) || 1;
  const adm1: TrendAdm1Cell[] = tally.slice(0, 24).map((c) => ({
    code: c.code, name: c.name, volume: c.volume, share: +(c.volume / adm1Total).toFixed(4),
  }));

  return {
    parameter: q.parameter,
    geography_id: q.geography_id,
    generated_at: new Date().toISOString(),
    window_days: windowDays,
    total_volume: totalVolume,
    velocity,
    trend: directionOf(velocity),
    mean_sentiment: meanSentiment,
    sentiment_method: sentimentMethod,
    series,
    topics,
    adm1,
    platforms: contributing,
    sources: contributing.includes("gdelt") ? ["GDELT"] : [],
  };
}

// ─── Orchestration ────────────────────────────────────────────────────────────

import { termsFor } from "./sources/social";

export interface TrendsRunResult {
  cells: number;
  cellsWithData: number;
  countries: number;
  totalVolume: number;
  perProvider: Record<string, number>;
}

export async function runTrends(opts: {
  countries?: string[] | null;
  daysBack?: number;
  cellConcurrency?: number;
} = {}): Promise<TrendsRunResult> {
  const windowDays = opts.daysBack ?? 14;
  const filter = opts.countries && opts.countries.length ? new Set(opts.countries) : null;
  const cellConcurrency = opts.cellConcurrency ?? 2;

  const params = await readJson<Param[]>(path.join(OUT, "parameters.json"));
  const geos = await readJson<Geo[]>(path.join(OUT, "geographies.json"));
  const countries = geos.filter((g) => g.level === "country" && (!filter || filter.has(g.iso_code)));

  await fs.mkdir(path.join(OUT, "social-trends"), { recursive: true });
  await fs.mkdir(path.join(OUT, "social"), { recursive: true });

  const enabled = ALL_SOCIAL_PROVIDERS.filter((p) => p.enabled());
  console.log(
    `[trends] enabled providers: ${enabled.map((p) => p.key).join(", ") || "none"}` +
    `; dormant: ${ALL_SOCIAL_PROVIDERS.filter((p) => !p.enabled()).map((p) => p.key).join(", ") || "none"}`,
  );
  if (!enabled.length) { console.warn("[trends] no enabled providers — nothing to do"); return { cells: 0, cellsWithData: 0, countries: 0, totalVolume: 0, perProvider: {} }; }

  const queries: DocumentQuery[] = [];
  for (const geo of countries) {
    for (const param of params) {
      queries.push({
        parameter: param.slug,
        geography_id: geo.iso_code,
        country_es: geo.name_es,
        country_en: geo.name_en ?? geo.name_es,
        daysBack: windowDays,
      });
    }
  }

  const perProvider: Record<string, number> = {};
  const cellsByCountry = new Map<string, TrendData[]>();
  let cellsWithData = 0;
  let totalVolume = 0;

  // Run each provider in the SAME index slot so bakeCell can map results→provider.
  await mapLimit(queries, cellConcurrency, async (q) => {
    const lang = q.geography_id === "BRA" ? "pt" : "es";
    const queryTerms = termsFor(q.parameter, lang as "es" | "pt");
    const results: SocialFetchResult[] = [];
    for (const prov of ALL_SOCIAL_PROVIDERS) {
      if (!prov.enabled()) { results.push({ posts: [] }); continue; }
      try {
        const r = await prov.fetch(q);
        results.push(r);
        const n = r.posts.length;
        if (n) perProvider[prov.key] = (perProvider[prov.key] ?? 0) + n;
      } catch (e) {
        console.warn(`  [trends:${prov.key}] ${q.parameter}/${q.geography_id} threw: ${(e as Error).message}`);
        results.push({ posts: [] });
      }
    }
    const cell = bakeCell(q, results, queryTerms, windowDays);
    if (cell) {
      await fs.writeFile(
        path.join(OUT, "social-trends", `${q.parameter}__${q.geography_id}.json`),
        JSON.stringify(cell, null, 2) + "\n",
      );
      cellsWithData++;
      totalVolume += cell.total_volume;
      const arr = cellsByCountry.get(q.geography_id) ?? [];
      arr.push(cell);
      cellsByCountry.set(q.geography_id, arr);
      process.stdout.write(`[trends] ${q.parameter}__${q.geography_id} vol=${cell.total_volume} vel=${cell.velocity} topics=${cell.topics.length} adm1=${cell.adm1.length}\n`);
    }
  });

  // ── Country rollups + global index ──────────────────────────────────────────
  const now = new Date().toISOString();
  const indexKeys: TrendsIndexEntry[] = [];
  const allPlatforms = new Set<string>();

  for (const [iso3, cells] of cellsByCountry) {
    const byPillar: SocialPillarCell[] = cells.map((c) => ({
      parameter: c.parameter,
      volume: c.total_volume,
      velocity: c.velocity,
      trend: c.trend,
      mean_sentiment: c.mean_sentiment,
      top_topic: c.topics[0] ? { label_es: c.topics[0].label_es, label_en: c.topics[0].label_en, volume: c.topics[0].volume } : undefined,
    }));
    // Cross-pillar ADM1 volume (sum by state code).
    const admMap = new Map<string, { name: string; volume: number }>();
    for (const c of cells) for (const a of c.adm1) {
      const cur = admMap.get(a.code) ?? { name: a.name, volume: 0 };
      cur.volume += a.volume; admMap.set(a.code, cur);
    }
    const admTotal = [...admMap.values()].reduce((a, v) => a + v.volume, 0) || 1;
    const adm1: TrendAdm1Cell[] = [...admMap.entries()]
      .map(([code, v]) => ({ code, name: v.name, volume: v.volume, share: +(v.volume / admTotal).toFixed(4) }))
      .sort((a, b) => b.volume - a.volume).slice(0, 24);

    const sentiments = cells.map((c) => c.mean_sentiment).filter((s): s is number => s != null);
    const meanSent = sentiments.length ? +(sentiments.reduce((a, b) => a + b, 0) / sentiments.length).toFixed(3) : null;
    const platforms = [...new Set(cells.flatMap((c) => c.platforms))];
    platforms.forEach((p) => allPlatforms.add(p));

    // Dedupe by folded label so the same theme (e.g. one recurring across pillars)
    // isn't listed repeatedly in the country snapshot.
    const seenTopic = new Set<string>();
    const topTopics = cells
      .flatMap((c) => c.topics.map((t) => ({ ...t, parameter: c.parameter })))
      .sort((a, b) => b.volume - a.volume)
      .filter((t) => {
        const k = (t.label_es || t.label_en || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").trim();
        if (!k || seenTopic.has(k)) return false;
        seenTopic.add(k); return true;
      })
      .slice(0, 12);

    const rollup: SocialRollup = {
      geography_id: iso3,
      generated_at: now,
      window_days: windowDays,
      total_volume: cells.reduce((a, c) => a + c.total_volume, 0),
      mean_sentiment: meanSent,
      platforms,
      by_pillar: byPillar.sort((a, b) => b.velocity - a.velocity || b.volume - a.volume),
      adm1,
      top_topics: topTopics,
    };
    await fs.writeFile(path.join(OUT, "social", `${iso3}.json`), JSON.stringify(rollup, null, 2) + "\n");

    for (const c of cells) {
      indexKeys.push({
        parameter: c.parameter, geography_id: iso3, volume: c.total_volume,
        velocity: c.velocity, trend: c.trend, mean_sentiment: c.mean_sentiment,
        top_topic: c.topics[0]?.label_es,
      });
    }
  }

  const hot = indexKeys.slice().sort((a, b) => b.velocity - a.velocity || b.volume - a.volume).slice(0, 40);
  const index: TrendsIndex = {
    generated_at: now,
    window_days: windowDays,
    platforms: [...allPlatforms],
    countries: [...cellsByCountry.keys()].sort(),
    keys: indexKeys,
    hot,
  };
  await fs.writeFile(path.join(OUT, "social-trends", "_index.json"), JSON.stringify(index, null, 2) + "\n");

  console.log(
    `[trends] done — ${cellsWithData}/${queries.length} cells with data across ${cellsByCountry.size} countries, ` +
    `total volume ${totalVolume} (${Object.entries(perProvider).map(([k, n]) => `${k}:${n}`).join(", ") || "—"})`,
  );
  return { cells: queries.length, cellsWithData, countries: cellsByCountry.size, totalVolume, perProvider };
}

// CLI shim.
if (import.meta.main) {
  const arg = (n: string) => process.argv.find((a) => a.startsWith(`--${n}=`))?.split("=")[1];
  runTrends({
    countries: arg("countries") ? arg("countries")!.split(",") : null,
    daysBack: arg("days-back") ? Math.max(1, parseInt(arg("days-back")!, 10)) : 14,
    cellConcurrency: arg("concurrency") ? parseInt(arg("concurrency")!, 10) : 2,
  }).catch((err) => { console.error("[trends] failed:", err); process.exit(1); });
}
