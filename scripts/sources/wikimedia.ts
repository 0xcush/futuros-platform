/**
 * wikimedia.ts — Wikimedia Pageviews harvester: the civic-attention signal.
 *
 * A THIRD kind of social signal, distinct from the two GDELT layers:
 *   - GKG (gkg.ts)          = what the PRESS publishes (news topics).
 *   - Events (gdelt-events) = coded civic EVENTS (protests, conflict, cooperation).
 *   - Wikimedia (this)      = what the PUBLIC actively SEEKS OUT — real Wikipedia
 *                            pageviews of the DECISION-MAKERS Futuros already tracks.
 *
 * Rather than the entertainment-dominated "top articles per country" list, we invert
 * it: for each tracked persona (public/data/personas/_index.json) we pull that
 * person's own Wikipedia article pageview trajectory (per-article endpoint). This is
 * dense, always-populated, and uniquely civic — "attention on the region's officials"
 * — and it links straight back to the persona records.
 *
 * Source: Wikimedia Analytics (AQS) REST API — KEYLESS, CC BY-SA, ~200 req/min with
 * a real User-Agent. Endpoint (verified live):
 *   per-article/{project}/all-access/all-agents/{Article}/daily/{start}/{end}
 *     → daily views for one article. Persona name → underscored title on es.wikipedia
 *       (pt.wikipedia for Brazil). A persona that returns data has a real article.
 *
 * Honesty: views are Wikimedia's own counts; every item links to the real article and
 * to the tracked persona; method-tagged "pageview-attention". Country attribution is
 * the persona's own country (not a viewer-geo claim). Country-level only. A persona
 * with no article / no data is simply omitted — never invented.
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ISO3_TO_ISO2, mapLimit, sleep } from "./lib";

const LATAM = new Set(Object.keys(ISO3_TO_ISO2)); // the 25 in-scope countries

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA = path.resolve(__dirname, "..", "..", "public", "data");

const AQS = "https://wikimedia.org/api/rest_v1/metrics/pageviews";
const UA = "FuturosSocial/1.0 (https://futuros.xyz; hola@futuros.xyz)";
const num = (v: string | undefined, d: number) => (v && Number.isFinite(Number(v)) ? Number(v) : d);
const WIKI_CONCURRENCY = num(process.env.WIKI_CONCURRENCY, 6);
const WIKI_MIN_GAP_MS = num(process.env.WIKI_MIN_GAP_MS, 250); // ~200/min budget

function fold(s: string): string {
  return (s || "").replace(/_/g, " ").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim();
}

// ─── Tracked civic entities (personas) ────────────────────────────────────────

export interface Persona { id: string; name: string; iso3: string; pillar: string | null; role?: string; layer?: number }
const OFFICE_WORDS = /(presidencia|comision|comissao|ministerio|secretaria|direccion|direcao|asamblea|pendiente|designacion|vacante|#\d)/i;

async function loadPersonas(filter: Set<string> | null): Promise<Persona[]> {
  try {
    const idx = JSON.parse(await fs.readFile(path.join(DATA, "personas", "_index.json"), "utf8")) as {
      entries?: { id: string; name: string; iso3: string; role?: string; layer?: number; draft?: boolean; parameter_affinity?: string[] | string }[];
    };
    const out: Persona[] = [];
    for (const e of idx.entries ?? []) {
      if (e.draft || !e.name || !e.iso3) continue;
      if (!LATAM.has(e.iso3)) continue;                    // 25-country scope (drop USA/global)
      if (filter && !filter.has(e.iso3)) continue;
      const words = e.name.trim().split(/\s+/);
      if (words.length < 2 || words.length > 5) continue;   // real personal names only
      if (OFFICE_WORDS.test(fold(e.name))) continue;         // skip office-title placeholders
      const pillar = Array.isArray(e.parameter_affinity) ? e.parameter_affinity[0] : e.parameter_affinity;
      out.push({ id: e.id, name: e.name, iso3: e.iso3, pillar: pillar ?? null, role: e.role, layer: e.layer });
    }
    return out;
  } catch { return []; }
}

// ─── AQS fetch (real UA, global pacing) ───────────────────────────────────────

let lastAt = 0;
async function aqsGet<T>(url: string): Promise<T | null> {
  const wait = Math.max(0, lastAt + WIKI_MIN_GAP_MS - Date.now());
  if (wait) await sleep(wait);
  lastAt = Date.now();
  try {
    const res = await fetch(url, { headers: { "User-Agent": UA, "Api-User-Agent": UA }, signal: AbortSignal.timeout(30_000) });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch { return null; }
}

function wikiHost(project: string): string { return project.replace(".wikipedia", ".wikipedia.org"); }

// ─── Name → canonical article resolution (cached) ─────────────────────────────
//
// Persona names carry extra surnames ("Claudia Sheinbaum Pardo") that hit redirect
// pages with near-zero views; the search-title endpoint maps them to the canonical
// article ("Claudia_Sheinbaum", the 23k-view page). We accept a match only if its
// canonical key shares the persona's significant name tokens (guards against a
// search jumping to an unrelated page). Resolutions are cached to _resolved.json.

const RESOLVED_PATH = path.join(DATA, "attention", "_resolved.json");
type Resolved = Record<string, { article: string; project: string } | null>; // persona_id → article (null = tried, no match)

function sigTokens(s: string): string[] {
  return fold(s).split(" ").filter((t) => t.length >= 3 && !["de", "da", "do", "del", "los", "las", "van", "von", "the"].includes(t));
}
/** Exact or nickname/stem match (John ↔ Johnny, Nasry ↔ Nasralla surname stays exact). */
function tokenClose(a: string, b: string): boolean {
  if (a === b) return true;
  if (a.length >= 4 && b.length >= 4 && (a.startsWith(b) || b.startsWith(a))) return true;
  return false;
}
function nameMatches(name: string, key: string): boolean {
  const nt = sigTokens(name);
  const kt = sigTokens(key.replace(/_/g, " "));
  if (!kt.length) return false;
  const shared = kt.filter((t) => nt.some((n) => tokenClose(n, t))).length;
  // canonical key tokens should be (mostly) a subset of the persona name.
  // One-token keys ("Bukele") need the single token present; longer keys allow
  // one spare surname particle on either side.
  if (kt.length === 1) return shared === 1;
  return shared >= Math.min(2, kt.length) && shared >= kt.length - 1;
}

/** Wikipedia projects to try, ordered. English Caribbean / Guyanese names live on en.wiki. */
function projectsFor(iso3: string): string[] {
  if (iso3 === "BRA") return ["pt.wikipedia", "en.wikipedia"];
  if (iso3 === "HTI") return ["fr.wikipedia", "en.wikipedia", "es.wikipedia"];
  if (iso3 === "SUR") return ["nl.wikipedia", "en.wikipedia", "es.wikipedia"];
  if (["JAM", "TTO", "GUY", "BLZ"].includes(iso3)) return ["en.wikipedia", "es.wikipedia"];
  return ["es.wikipedia", "en.wikipedia"];
}

/** Search query variants: full name, drop maternal surname, first+paternal, first+last. */
function searchQueries(name: string): string[] {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const out: string[] = [name.trim()];
  if (parts.length >= 3) {
    out.push(parts.slice(0, -1).join(" ")); // drop final (often maternal) surname
    out.push(`${parts[0]} ${parts[parts.length - 1]}`);
  }
  if (parts.length >= 4) {
    out.push(`${parts[0]} ${parts[parts.length - 2]}`); // first + paternal
    out.push(`${parts[0]} ${parts[1]} ${parts[parts.length - 2]}`); // two given + paternal
  }
  return [...new Set(out)];
}

// Nationality stems (folded) + public-office / disqualifier keywords for IDENTITY
// verification: a name-only match is not enough (persona "Carlos Sánchez" must not
// resolve to "Carlos Sánchez (futbolista)"). We fetch the candidate's summary and
// require it to look like the right PUBLIC figure of the right COUNTRY, and reject
// entertainment/sport namesakes.
const COUNTRY_STEMS: Record<string, string[]> = {
  MEX: ["mexic"], ARG: ["argentin"], COL: ["colombian", "colombia"], CHL: ["chilen", "chile"],
  PER: ["peruan"], VEN: ["venezolan", "venezuela"], BRA: ["brasil"], BOL: ["bolivian", "bolivia"],
  ECU: ["ecuatorian", "ecuador"], PRY: ["paraguay"], URY: ["uruguay"], CRI: ["costarricense", "costa rica"],
  PAN: ["panamen", "panama"], GTM: ["guatemaltec", "guatemala"], HND: ["hondure", "honduras"],
  SLV: ["salvadore", "el salvador"], NIC: ["nicaraguen", "nicaragua"], CUB: ["cuban", "cuba"],
  DOM: ["dominican"], HTI: ["haitian", "haiti"], JAM: ["jamaiquin", "jamaica", "jamaican"],
  TTO: ["trinid", "tobago"], GUY: ["guyan"], SUR: ["surinam"], BLZ: ["belic", "belize"],
};
const ROLE_WORDS = ["president", "ministr", "gobern", "politic", "polític", "diputad", "senador", "legislador", "juez", "fiscal", "alcald", "funcionari", "congres", "parlament", "canciller", "magistrad", "embajador", "sindical", "activist", "empresari", "economist", "abogad", "rector", "obispo", "cardenal", "secretari", "director", "presidenta", "prime minister", "premier", "head of government", "head of state", "governor", "attorney general", "vice president", "vice-president", "politician", "statesman"];
const DISQUALIFIERS = ["futbolista", "futebolista", "cantante", "actriz", " actor ", "deportista", "musico", "tenista", "beisbolista", "boxeador", "youtuber", "influencer", " futbol", "cantautor", "reggaeton", "seleccion de futbol", "club de futbol", "videojuego", "pelicula", "banda de", "album", "modelo ", " dj ", "jugador de"];

async function resolveArticle(persona: Persona): Promise<{ article: string; project: string } | null> {
  for (const project of projectsFor(persona.iso3)) {
    for (const q of searchQueries(persona.name)) {
      const search = await aqsGet<{ pages?: { key: string }[] }>(
        `https://${wikiHost(project)}/w/rest.php/v1/search/title?q=${encodeURIComponent(q)}&limit=3`,
      );
      const candidates = (search?.pages ?? []).map((p) => p.key).filter(Boolean);
      for (const key of candidates) {
        if (!nameMatches(persona.name, key)) continue;

        // Identity verification via the article summary (also follows redirects → canonical).
        const sum = await aqsGet<{ description?: string; extract?: string; titles?: { canonical?: string } }>(
          `https://${wikiHost(project)}/api/rest_v1/page/summary/${encodeURIComponent(key)}`,
        );
        const text = fold(`${sum?.description ?? ""} ${sum?.extract ?? ""}`);
        if (!text) continue;                                          // no summary → try next
        if (DISQUALIFIERS.some((d) => text.includes(d))) continue;    // entertainment/sport namesake
        const countryHit = (COUNTRY_STEMS[persona.iso3] ?? []).some((c) => text.includes(c));
        const roleHit = ROLE_WORDS.some((r) => text.includes(r));
        if (!countryHit && !roleHit) continue;                        // not identifiably the right public figure
        return { article: (sum?.titles?.canonical ?? key).replace(/ /g, "_"), project };
      }
    }
  }
  return null;
}
function articleUrl(project: string, article: string): string {
  return `https://${project}.org/wiki/${encodeURIComponent(article)}`;
}
function dayStamp(msAgo: number): string {
  const dt = new Date(Date.now() - msAgo);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${dt.getUTCFullYear()}${p(dt.getUTCMonth() + 1)}${p(dt.getUTCDate())}`;
}

/** Per-article daily view trajectory over the window (offset 1d for data lag). */
async function articleViews(project: string, article: string, days: number): Promise<{ date: string; views: number }[]> {
  const start = dayStamp((days + 1) * 86_400_000);
  const end = dayStamp(1 * 86_400_000);
  const url = `${AQS}/per-article/${project}/all-access/all-agents/${encodeURIComponent(article)}/daily/${start}/${end}`;
  const json = await aqsGet<{ items?: { timestamp: string; views: number }[] }>(url);
  return (json?.items ?? []).map((it) => ({ date: `${it.timestamp.slice(0, 4)}-${it.timestamp.slice(4, 6)}-${it.timestamp.slice(6, 8)}`, views: Number(it.views) || 0 }));
}

// ─── Harvest ──────────────────────────────────────────────────────────────────

export interface PersonaAttn {
  persona_id: string;
  name: string;
  iso3: string;
  pillar: string | null;
  role?: string;
  project: string;
  url: string;
  views: number;                    // summed over window
  series: { date: string; views: number }[];
}

export interface AttnHarvest {
  byCountry: Record<string, PersonaAttn[]>;
  days: number;
  personasTried: number;
  personasResolved: number;
}

/**
 * For each tracked persona, pull their Wikipedia article's pageview trajectory. Keep
 * those with real data (a resolvable article + views) — the civic-attention signal.
 */
export async function harvestAttention(opts: { countries?: string[] | null; days?: number } = {}): Promise<AttnHarvest> {
  const days = Math.max(2, Math.min(opts.days ?? 7, 30));
  const filter = opts.countries && opts.countries.length ? new Set(opts.countries) : null;
  const personas = await loadPersonas(filter);

  // Load resolution cache (persona_id → canonical article, or null = tried-no-match).
  let cache: Resolved = {};
  try { cache = JSON.parse(await fs.readFile(RESOLVED_PATH, "utf8")) as Resolved; } catch { /* first run */ }
  let cacheDirty = false;

  const byCountry: Record<string, PersonaAttn[]> = {};
  let resolved = 0;

  await mapLimit(personas, WIKI_CONCURRENCY, async (p) => {
    // Resolve canonical article (cache-first), identity-verified.
    let entry = cache[p.id];
    if (entry === undefined) {
      entry = await resolveArticle(p);
      cache[p.id] = entry; cacheDirty = true;
    }
    if (!entry) return;                                   // no resolvable article → omit
    const series = await articleViews(entry.project, entry.article, days);
    const views = series.reduce((s, x) => s + x.views, 0);
    if (!series.length || views <= 0) return;             // resolved but no attention → omit
    resolved++;
    (byCountry[p.iso3] ??= []).push({
      persona_id: p.id, name: p.name, iso3: p.iso3, pillar: p.pillar, role: p.role,
      project: entry.project, url: articleUrl(entry.project, entry.article), views, series,
    });
  });

  if (cacheDirty) {
    await fs.mkdir(path.dirname(RESOLVED_PATH), { recursive: true });
    await fs.writeFile(RESOLVED_PATH, JSON.stringify(cache, null, 0) + "\n");
  }
  // Dedupe by resolved article within a country (persona index has same-person dupes
  // across role slots; both resolve to one article → would double-count).
  for (const iso3 of Object.keys(byCountry)) {
    const seen = new Set<string>();
    byCountry[iso3] = byCountry[iso3]
      .sort((a, b) => b.views - a.views)
      .filter((p) => (seen.has(p.url) ? false : (seen.add(p.url), true)));
  }
  console.log(`[wikimedia] resolved ${resolved}/${personas.length} tracked personas to live Wikipedia attention across ${Object.keys(byCountry).length} countries (${days}d)`);
  return { byCountry, days, personasTried: personas.length, personasResolved: resolved };
}
