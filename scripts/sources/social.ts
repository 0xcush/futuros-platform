/**
 * social.ts — social / real-time trend providers (the "pulse" layer).
 *
 * A fourth source kind alongside numeric series, documents, and signals. Each
 * provider answers one (pillar × country) `DocumentQuery` with a
 * `SocialFetchResult` — recent posts (snippet+link only), a daily volume series,
 * and a daily tone (sentiment) series. The bake (`bake-trends.ts`) merges these
 * across providers into per-(pillar×country) trend cells with topics, velocity
 * (spike), sentiment, and a per-state (ADM1) breakdown.
 *
 * State-level signal: GDELT's GEO 2.0 API is unreliable (the endpoint 404s), so
 * the ADM1 breakdown is derived by TEXT-MATCHING each post's title/snippet against
 * the country's state + capital names (`matchAdm1`). Honest label: "mentions that
 * name the state", not geo-coded location — a clean, self-contained attention
 * signal that needs no extra API call.
 *
 * Honesty contract (shared with scripts/sources): posts carry a real URL + snippet
 * ONLY; aggregates (volume, tone, per-state counts) are DERIVED, never faked; a
 * dead/keyless provider returns an EMPTY result, never throws.
 *
 * Free-first: GDELT needs no key. Reddit / YouTube / Google Trends are wired but
 * `enabled()`-gated on their env keys — dormant until set, then they light up.
 */

import {
  type DocumentQuery, type DocLang,
  ISO3_TO_FIPS, ISO3_TO_ISO2, cleanSnippet, normalizeUrl, detectLang, sha1, sleep,
} from "./lib";
import { ADM1_BY_ISO3 } from "../../src/data/adm1-units";
import { getGkgHarvest } from "./gkg";
import { rssPressProvider } from "./social-rss";

// ─── Types ───────────────────────────────────────────────────────────────────

export type SocialPlatform =
  | "gdelt" | "reddit" | "youtube" | "googletrends" | "bluesky" | (string & {});

export interface SocialPost {
  /** `${platform}-${sha1(normalizedUrl).slice(0,12)}`. */
  id: string;
  platform: SocialPlatform;
  url: string;
  title: string;
  snippet: string;          // snippet ONLY, capped — never a full body
  source: string;           // outlet / subreddit / channel / domain
  date: string;             // ISO; "" if unknown
  lang: DocLang;
  score?: number;           // engagement (upvotes / views / likes) when available
  parameter: string;        // pillar slug
  geography_id: string;     // ISO3
  /** Real ADM1 codes (GDELT-geocoded, snapped to nearest unit). When present,
   *  used verbatim by tallyAdm1 instead of headline text-matching. */
  adm1Codes?: string[];
  /** Clustering input override (e.g. GKG entity names) when richer than title. */
  topicText?: string;
}

export interface DailyPoint { date: string; value: number }          // value = count
export interface DailyTone { date: string; tone: number }            // tone normalized to [-1,1]

export interface SocialFetchResult {
  posts: SocialPost[];
  volSeries?: DailyPoint[];      // daily mention volume (uncapped when provider-native)
  toneSeries?: DailyTone[];      // daily mean tone, normalized to [-1,1]
}

export interface SocialProvider {
  key: SocialPlatform;
  /** Env-gated; a provider missing its key returns false ⇒ skipped, not failed. */
  enabled: () => boolean;
  /** Dead/keyless provider ⇒ empty result, never throws. */
  fetch: (q: DocumentQuery) => Promise<SocialFetchResult>;
}

const EMPTY: SocialFetchResult = { posts: [] };

// ─── Per-pillar topic terms (mirror providers.ts; drive every provider query) ──

interface TermSet { es: string[]; pt: string[] }

const TOPIC_TERMS: Record<string, TermSet> = {
  salud: {
    es: ["sistema de salud", "cobertura sanitaria", "reforma sanitaria", "salud pública"],
    pt: ["sistema de saúde", "saúde pública", "cobertura de saúde", "SUS"],
  },
  educacion: {
    es: ["reforma educativa", "cobertura escolar", "aprendizajes", "deserción escolar"],
    pt: ["educação básica", "rede escolar", "aprendizagem", "evasão escolar"],
  },
  "trabajo-economia": {
    es: ["empleo formal", "informalidad laboral", "crecimiento económico", "desigualdad de ingresos"],
    pt: ["emprego formal", "informalidade", "crescimento econômico", "desigualdade de renda"],
  },
  seguridad: {
    es: ["seguridad ciudadana", "tasa de homicidios", "crimen organizado", "violencia"],
    pt: ["segurança pública", "taxa de homicídios", "crime organizado", "violência"],
  },
  "justicia-estado-derecho": {
    es: ["estado de derecho", "independencia judicial", "corrupción", "sistema de justicia"],
    pt: ["estado de direito", "independência judicial", "corrupção", "sistema de justiça"],
  },
  "medio-ambiente-clima": {
    es: ["cambio climático", "deforestación", "energías renovables", "emisiones"],
    pt: ["mudança climática", "desmatamento", "energia renovável", "emissões"],
  },
  infraestructura: {
    es: ["banda ancha", "conectividad digital", "infraestructura de transporte", "brecha digital"],
    pt: ["banda larga", "conectividade", "infraestrutura de transporte", "exclusão digital"],
  },
  "innovacion-soberania-tecnologica": {
    es: ["inteligencia artificial", "soberanía digital", "innovación tecnológica", "centro de datos"],
    pt: ["inteligência artificial", "soberania digital", "inovação tecnológica", "data center"],
  },
  "cohesion-social-inclusion": {
    es: ["desigualdad social", "inclusión social", "pueblos indígenas", "brecha de género"],
    pt: ["desigualdade social", "inclusão social", "povos indígenas", "desigualdade de gênero"],
  },
  "gobernanza-democratica": {
    es: ["democracia", "transparencia", "integridad electoral", "participación ciudadana"],
    pt: ["democracia", "transparência", "integridade eleitoral", "participação cidadã"],
  },
};

function langForCountry(iso3: string): DocLang {
  return iso3 === "BRA" ? "pt" : "es";
}
export function termsFor(parameter: string, lang: DocLang): string[] {
  const t = TOPIC_TERMS[parameter];
  if (!t) return [];
  return lang === "pt" ? t.pt : t.es;
}

function hostnameOf(url: string): string {
  try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; }
}

function mkPost(args: {
  platform: SocialPlatform; url: string; title: string; source: string;
  date: string; snippet: string; lang: DocLang; q: DocumentQuery; score?: number;
}): SocialPost {
  return {
    id: `${args.platform}-${sha1(normalizeUrl(args.url)).slice(0, 12)}`,
    platform: args.platform,
    url: args.url,
    title: args.title.trim(),
    snippet: cleanSnippet(args.snippet),
    source: args.source,
    date: args.date,
    lang: args.lang,
    score: args.score,
    parameter: args.q.parameter,
    geography_id: args.q.geography_id,
  };
}

/** YYYYMMDDTHHMMSSZ → ISO; "" if unparseable. */
function gdeltDateToIso(s: string): string {
  const m = String(s || "").match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}.000Z`;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? "" : d.toISOString();
}
function dayOf(iso: string): string {
  return iso && iso.length >= 10 ? iso.slice(0, 10) : "";
}

// ─── GDELT rate-limit scheduler (serialized, configurable gap) ────────────────
//
// GDELT enforces "one request every 5 seconds" (verified — a faster rate returns
// HTTP 429 "Please limit requests to one every 5 seconds"). We serialize ALL GDELT
// calls through one queue with a 6s default gap (safety margin). A 429 still
// degrades to an empty result. Gap is env-tunable.

const GDELT_MIN_GAP_MS = Math.max(5000, Number(process.env.GDELT_SOCIAL_GAP_MS ?? 6000));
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

function gdeltQuery(q: DocumentQuery, lang: DocLang): string | null {
  const fips = ISO3_TO_FIPS[q.geography_id];
  if (!fips) return null;
  const terms = termsFor(q.parameter, lang);
  if (!terms.length) return null;
  const sourcelang = lang === "pt" ? "portuguese" : "spanish";
  const orGroup = `(${terms.map((t) => `"${t}"`).join(" OR ")})`;
  return `${orGroup} sourcecountry:${fips} sourcelang:${sourcelang}`;
}

/** GDELT timespan token, clamped to [1,90] days. */
function gdeltTimespan(daysBack: number): string {
  return `${Math.min(Math.max(Math.round(daysBack), 1), 90)}d`;
}

interface GdeltTimeline { timeline?: { data?: { date?: string; value?: number }[] }[] }

// GDELT-specific fetch with LONG 429 backoff. A "Please limit requests" 429 means
// the IP is in a penalty box that a short retry won't escape; because all GDELT
// calls are serialized through gdeltSchedule, one long backoff here pauses the
// whole bake until the penalty clears, rather than silently emptying every cell.
async function gdeltFetchJson<T>(url: string): Promise<T | null> {
  const MAX = 4;
  for (let attempt = 0; attempt <= MAX; attempt++) {
    let res: Response;
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 45_000);
      res = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 FuturosSocial/1.0" }, signal: ctrl.signal });
      clearTimeout(timer);
    } catch {
      if (attempt === MAX) return null;
      await sleep(3000 * (attempt + 1));
      continue;
    }
    if (res.ok) { try { return (await res.json()) as T; } catch { return null; } }
    if (res.status === 429 && attempt < MAX) {
      await sleep(Math.min(60_000, 8000 * 2 ** attempt)); // 8s,16s,32s,60s
      continue;
    }
    return null; // 404 / non-retryable / retries exhausted
  }
  return null;
}

async function gdeltArtList(query: string, timespan: string, max: number): Promise<any[]> {
  const url =
    `https://api.gdeltproject.org/api/v2/doc/doc?query=${encodeURIComponent(query)}` +
    `&mode=ArtList&maxrecords=${max}&sort=DateDesc&timespan=${timespan}&format=json`;
  const json = await gdeltSchedule(() => gdeltFetchJson<{ articles?: any[] }>(url));
  return json?.articles ?? [];
}

async function gdeltTimeline(query: string, timespan: string, mode: string): Promise<{ date?: string; value?: number }[]> {
  const url =
    `https://api.gdeltproject.org/api/v2/doc/doc?query=${encodeURIComponent(query)}` +
    `&mode=${mode}&timespan=${timespan}&format=json`;
  const json = await gdeltSchedule(() => gdeltFetchJson<GdeltTimeline>(url));
  return json?.timeline?.[0]?.data ?? [];
}

/** Normalize GDELT average tone (~ -10..+10 typical) to [-1,1]. */
function normTone(v: number): number {
  const x = v / 10;
  return x < -1 ? -1 : x > 1 ? 1 : x;
}

// The DOC-API path is superseded by the GKG file path (gkgFileProvider), which is
// not rate-limited and carries real geo. It stays available but is OFF by default;
// set GDELT_DOC_API=1 to re-enable it (e.g. from an IP that isn't penalised).
export const gdeltSocialProvider: SocialProvider = {
  key: "gdelt-doc",
  enabled: () => process.env.GDELT_DOC_API === "1",
  fetch: async (q) => {
    const lang = langForCountry(q.geography_id);
    const query = gdeltQuery(q, lang);
    if (!query) return EMPTY;
    const timespan = gdeltTimespan(q.daysBack);

    // 3 calls/cell (serialized at 6s): articles (sample docs + topics + ADM1
    // text-match material), volume (uncapped daily counts), tone (sentiment).
    const [articles, volRaw, toneRaw] = await Promise.all([
      gdeltArtList(query, timespan, 250).catch(() => []),
      gdeltTimeline(query, timespan, "TimelineVolRaw").catch(() => []),
      gdeltTimeline(query, timespan, "TimelineTone").catch(() => []),
    ]);

    const volSeries: DailyPoint[] = [];
    for (const p of volRaw) {
      const day = dayOf(gdeltDateToIso(String(p.date ?? "")));
      if (day) volSeries.push({ date: day, value: Number(p.value) || 0 });
    }
    const toneSeries: DailyTone[] = [];
    for (const p of toneRaw) {
      const day = dayOf(gdeltDateToIso(String(p.date ?? "")));
      if (day && Number.isFinite(Number(p.value))) toneSeries.push({ date: day, tone: normTone(Number(p.value)) });
    }

    const posts: SocialPost[] = [];
    for (const a of articles) {
      const u = String(a.url || "");
      if (!u) continue;
      const docLang: DocLang =
        /portug/i.test(String(a.language)) ? "pt" : /english/i.test(String(a.language)) ? "en" : "es";
      posts.push(mkPost({
        platform: "gdelt",
        url: u,
        title: String(a.title || ""),
        source: String(a.domain || hostnameOf(u) || "GDELT"),
        date: gdeltDateToIso(String(a.seendate || "")),
        snippet: String(a.title || ""), // ArtList gives no body — headline only
        lang: docLang,
        q,
      }));
    }

    return { posts, volSeries, toneSeries };
  },
};

// ─── Reddit (wired; dormant until REDDIT_CLIENT_ID/SECRET set) ─────────────────

const REDDIT_SUBS: Record<string, string[]> = {
  ARG: ["argentina", "RepublicaArgentina", "buenosaires"],
  BOL: ["bolivia"], BRA: ["brasil", "saopaulo", "riodejaneiro", "BrasildoB"],
  CHL: ["chile", "santiago"], COL: ["Colombia", "bogota", "medellin"],
  CRI: ["costa_rica"], CUB: ["cuba"], DOM: ["Dominican"], ECU: ["ecuador"],
  GTM: ["Guatemala"], HND: ["Honduras"], MEX: ["mexico", "CdMx", "Monterrey", "guadalajara"],
  NIC: ["Nicaragua"], PAN: ["panama"], PER: ["PERU", "lima"], PRY: ["Paraguay"],
  SLV: ["ElSalvador"], URY: ["uruguay", "Montevideo"], VEN: ["vzla", "caracas"],
  JAM: ["jamaica"], TTO: ["TrinidadandTobago"], GUY: ["Guyana"], SUR: ["Suriname"], BLZ: ["BelizeNews"],
};

let redditToken: { value: string; exp: number } | null = null;
async function redditAuth(): Promise<string | null> {
  const id = process.env.REDDIT_CLIENT_ID;
  const secret = process.env.REDDIT_CLIENT_SECRET;
  if (!id || !secret) return null;
  if (redditToken && redditToken.exp > Date.now() + 30_000) return redditToken.value;
  try {
    const res = await fetch("https://www.reddit.com/api/v1/access_token", {
      method: "POST",
      headers: {
        Authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString("base64")}`,
        "Content-Type": "application/x-www-form-urlencoded",
        "User-Agent": "FuturosSocial/1.0",
      },
      body: "grant_type=client_credentials",
    });
    if (!res.ok) return null;
    const j = (await res.json()) as { access_token?: string; expires_in?: number };
    if (!j.access_token) return null;
    redditToken = { value: j.access_token, exp: Date.now() + (j.expires_in ?? 3600) * 1000 };
    return redditToken.value;
  } catch { return null; }
}

export const redditProvider: SocialProvider = {
  key: "reddit",
  enabled: () => !!(process.env.REDDIT_CLIENT_ID && process.env.REDDIT_CLIENT_SECRET),
  fetch: async (q) => {
    const token = await redditAuth();
    if (!token) return EMPTY;
    const subs = REDDIT_SUBS[q.geography_id] ?? [];
    if (!subs.length) return EMPTY;
    const lang = langForCountry(q.geography_id);
    const terms = termsFor(q.parameter, lang);
    if (!terms.length) return EMPTY;
    const since = (Date.now() - q.daysBack * 86_400_000) / 1000;
    const qstr = terms.map((t) => `"${t}"`).join(" OR ");
    const posts: SocialPost[] = [];
    const volByDay = new Map<string, number>();
    for (const sub of subs) {
      const url =
        `https://oauth.reddit.com/r/${encodeURIComponent(sub)}/search?` +
        `q=${encodeURIComponent(qstr)}&restrict_sr=1&sort=new&limit=15&t=month&raw_json=1`;
      let children: any[] = [];
      try {
        const res = await fetch(url, { headers: { Authorization: `Bearer ${token}`, "User-Agent": "FuturosSocial/1.0" } });
        if (!res.ok) continue;
        children = ((await res.json()) as any)?.data?.children ?? [];
      } catch { continue; }
      for (const c of children) {
        const d = c?.data ?? {};
        const created = Number(d.created_utc) || 0;
        if (created && created < since) continue;
        const permalink = d.permalink ? `https://www.reddit.com${d.permalink}` : String(d.url || "");
        if (!permalink) continue;
        const iso = created ? new Date(created * 1000).toISOString() : "";
        const day = dayOf(iso);
        if (day) volByDay.set(day, (volByDay.get(day) ?? 0) + 1);
        posts.push(mkPost({
          platform: "reddit",
          url: permalink,
          title: String(d.title || ""),
          source: `r/${sub}`,
          date: iso,
          snippet: String(d.selftext || d.title || "").slice(0, 280),
          lang: detectLang(String(d.title || ""), lang),
          score: Number(d.score) || undefined,
          q,
        }));
      }
      await sleep(150);
    }
    const volSeries = [...volByDay.entries()].sort().map(([date, value]) => ({ date, value }));
    return { posts, volSeries };
  },
};

// ─── YouTube Data API (wired; dormant until YOUTUBE_API_KEY set) ───────────────

export const youtubeProvider: SocialProvider = {
  key: "youtube",
  enabled: () => !!process.env.YOUTUBE_API_KEY,
  fetch: async (q) => {
    const key = process.env.YOUTUBE_API_KEY;
    if (!key) return EMPTY;
    const region = ISO3_TO_ISO2[q.geography_id];
    if (!region) return EMPTY;
    const lang = langForCountry(q.geography_id);
    const terms = termsFor(q.parameter, lang);
    if (!terms.length) return EMPTY;
    const publishedAfter = new Date(Date.now() - q.daysBack * 86_400_000).toISOString();
    const search = `${terms.slice(0, 2).join(" ")}`;
    const url =
      `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&order=date&maxResults=12` +
      `&regionCode=${region}&relevanceLanguage=${lang}&publishedAfter=${encodeURIComponent(publishedAfter)}` +
      `&q=${encodeURIComponent(search)}&key=${key}`;
    let items: any[] = [];
    try {
      const res = await fetch(url);
      if (!res.ok) return EMPTY;
      items = ((await res.json()) as any)?.items ?? [];
    } catch { return EMPTY; }
    const posts: SocialPost[] = [];
    const volByDay = new Map<string, number>();
    for (const it of items) {
      const vid = it?.id?.videoId;
      if (!vid) continue;
      const sn = it.snippet ?? {};
      const iso = sn.publishedAt ? new Date(sn.publishedAt).toISOString() : "";
      const day = dayOf(iso);
      if (day) volByDay.set(day, (volByDay.get(day) ?? 0) + 1);
      posts.push(mkPost({
        platform: "youtube",
        url: `https://www.youtube.com/watch?v=${vid}`,
        title: String(sn.title || ""),
        source: String(sn.channelTitle || "YouTube"),
        date: iso,
        snippet: String(sn.description || sn.title || "").slice(0, 280),
        lang: detectLang(`${sn.title ?? ""} ${sn.description ?? ""}`, lang),
        q,
      }));
    }
    const volSeries = [...volByDay.entries()].sort().map(([date, value]) => ({ date, value }));
    return { posts, volSeries };
  },
};

// ─── Google Trends via SerpApi (wired; dormant until SERPAPI_KEY set) ──────────

export const googleTrendsProvider: SocialProvider = {
  key: "googletrends",
  enabled: () => !!process.env.SERPAPI_KEY,
  fetch: async (q) => {
    const key = process.env.SERPAPI_KEY;
    if (!key) return EMPTY;
    const region = ISO3_TO_ISO2[q.geography_id];
    if (!region) return EMPTY;
    const lang = langForCountry(q.geography_id);
    const terms = termsFor(q.parameter, lang);
    if (!terms.length) return EMPTY;
    const queryTerm = terms[0];
    const url =
      `https://serpapi.com/search.json?engine=google_trends&data_type=RELATED_QUERIES` +
      `&geo=${region}&hl=${lang}&date=now+7-d&q=${encodeURIComponent(queryTerm)}&api_key=${key}`;
    let rising: any[] = [];
    try {
      const res = await fetch(url);
      if (!res.ok) return EMPTY;
      const j = (await res.json()) as any;
      rising = j?.related_queries?.rising ?? [];
    } catch { return EMPTY; }
    const posts: SocialPost[] = rising.slice(0, 12).map((r: any) => {
      const term = String(r.query || "");
      const link = r.link
        ? `https://trends.google.com${r.link}`
        : `https://www.google.com/search?q=${encodeURIComponent(term)}`;
      return mkPost({
        platform: "googletrends",
        url: link,
        title: term,
        source: "Google Trends",
        date: "",
        snippet: `Búsqueda emergente (${r.value ?? "rising"}) relacionada con «${queryTerm}».`,
        lang,
        score: typeof r.extracted_value === "number" ? r.extracted_value : undefined,
        q,
      });
    });
    return { posts };
  },
};

// ─── GDELT GKG static-file provider (primary; un-throttled, real geo) ──────────
//
// Serves each (pillar × country) cell from the single global harvest in gkg.ts.
// The harvest downloads a recent window of GKG CSV.zip files from the CDN ONCE
// (single-flight cached), so all ~250 cells share a few dozen plain downloads
// instead of hammering the rate-limited DOC API. Real ADM1 geo (snapped lat/long),
// GDELT-theme pillar classification, real PAGE_TITLE headlines, V1.5TONE sentiment.

export const gkgFileProvider: SocialProvider = {
  key: "gdelt",
  enabled: () => process.env.GKG_DISABLE !== "1",
  fetch: async (q) => {
    const harvest = await getGkgHarvest();
    if (!harvest.records.length) return EMPTY;
    const iso3 = q.geography_id;
    const lang = langForCountry(iso3);
    const posts: SocialPost[] = [];
    const volByDay = new Map<string, number>();
    const toneAcc = new Map<string, { sum: number; n: number }>();
    const seen = new Set<string>();
    for (const r of harvest.records) {
      if (!r.pillars.includes(q.parameter)) continue;
      const codes = r.geo[iso3];
      if (!codes) continue;                       // not attributed to this country
      if (seen.has(r.url)) continue;              // dedupe within the cell
      seen.add(r.url);
      volByDay.set(r.day, (volByDay.get(r.day) ?? 0) + 1);
      const a = toneAcc.get(r.day) ?? { sum: 0, n: 0 };
      a.sum += r.tone; a.n++; toneAcc.set(r.day, a);
      posts.push({
        id: `gdelt-${sha1(normalizeUrl(r.url)).slice(0, 12)}`,
        platform: "gdelt",
        url: r.url,
        title: r.title,
        snippet: cleanSnippet(r.title),
        source: r.domain || hostnameOf(r.url) || "GDELT",
        date: r.iso,
        lang: r.title ? detectLang(r.title, lang) : lang,
        parameter: q.parameter,
        geography_id: iso3,
        adm1Codes: codes.length ? codes : undefined,
        topicText: r.topicText || undefined,
      });
    }
    if (!posts.length) return EMPTY;
    const volSeries: DailyPoint[] = [...volByDay.entries()].sort().map(([date, value]) => ({ date, value }));
    const toneSeries: DailyTone[] = [...toneAcc.entries()].sort().map(([date, a]) => ({ date, tone: +(a.sum / a.n).toFixed(3) }));
    return { posts, volSeries, toneSeries };
  },
};

export const ALL_SOCIAL_PROVIDERS: SocialProvider[] = [
  rssPressProvider,
  gkgFileProvider,
  gdeltSocialProvider,
  redditProvider,
  youtubeProvider,
  googleTrendsProvider,
];

// ─── ADM1 attribution by text-match (the state-level spine) ───────────────────
//
// GDELT's GEO API being unavailable, we attribute mentions to states by scanning
// each post's title/snippet for the state's name, capital, or known aliases. This
// is an attention signal ("mentions that name the state"), self-contained and
// honest — never a geo-coded location claim.

interface Adm1Needle { code: string; name: string; res: RegExp[] }
const adm1IndexCache = new Map<string, Adm1Needle[]>();

function fold(s: string): string {
  return (s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
}
function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Build the per-country matcher: one or more word-boundary regexes per ADM1 unit
 * (folded state name + capital). Needles equal to or contained in the country's
 * common name, or shorter than 4 chars, are dropped to avoid country-name and
 * generic false positives (e.g. the State of "México" vs the country).
 */
function adm1Index(iso3: string, countryEs: string): Adm1Needle[] {
  const cached = adm1IndexCache.get(iso3);
  if (cached) return cached;
  const units = ADM1_BY_ISO3[iso3] ?? [];
  const countryFold = fold(countryEs);
  const out: Adm1Needle[] = [];
  for (const u of units) {
    const needles = new Set<string>();
    for (const raw of [u.name, (u as { capital?: string }).capital]) {
      const f = fold(raw ?? "");
      if (f.length < 4) continue;
      if (f === countryFold || countryFold.includes(f) || f.includes(countryFold)) continue;
      needles.add(f);
    }
    const res = [...needles].map((n) => new RegExp(`(^|[^a-z0-9])${escapeRe(n)}([^a-z0-9]|$)`, "i"));
    if (res.length) out.push({ code: u.code, name: u.name, res });
  }
  adm1IndexCache.set(iso3, out);
  return out;
}

/** Codes of every ADM1 unit named (state or capital) in the folded text. */
export function matchAdm1(iso3: string, countryEs: string, text: string): string[] {
  const f = ` ${fold(text)} `;
  const hits: string[] = [];
  for (const u of adm1Index(iso3, countryEs)) {
    if (u.res.some((re) => re.test(f))) hits.push(u.code);
  }
  return hits;
}

export interface Adm1Tally { code: string; name: string; volume: number }

/**
 * Tally per-state mentions by scanning each post's title+snippet for state/capital
 * names. Returns a descending volume tally (one mention per (post, state) hit).
 */
export function tallyAdm1(iso3: string, countryEs: string, posts: SocialPost[]): Adm1Tally[] {
  const units = ADM1_BY_ISO3[iso3] ?? [];
  const nameByCode = new Map(units.map((u) => [u.code, u.name]));
  const valid = new Set(units.map((u) => u.code));
  const counts = new Map<string, number>();
  for (const p of posts) {
    // Prefer real GDELT-geocoded ADM1 codes (GKG path); fall back to headline
    // text-match (DOC path / providers without geo).
    const codes = p.adm1Codes && p.adm1Codes.length
      ? p.adm1Codes.filter((c) => valid.has(c))
      : matchAdm1(iso3, countryEs, `${p.title} ${p.snippet}`);
    for (const code of codes) counts.set(code, (counts.get(code) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([code, volume]) => ({ code, name: nameByCode.get(code) ?? code, volume }))
    .sort((a, b) => b.volume - a.volume);
}
