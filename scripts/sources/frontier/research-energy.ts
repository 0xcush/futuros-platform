/**
 * research-energy.ts — frontier-technology corpus, two lanes:
 *
 *   research & talent   OPENAIRE_GRAPH · GITHUB_INNOVATION_GRAPH · ROR ·
 *                       OPENALEX_FRONTIER_TOPICS · DOAJ · ORCID_PUBLIC
 *   energy & datacenter WRI_GPPD · WRI_AQUEDUCT40 · GLOBAL_SOLAR_ATLAS
 *
 * Spec: `state/FRONTIER_SOURCES_2026-08.md` (§2.1, §2.2, §3.8, §3.9, §4, §7).
 * Citation prefixes: `state/FRONTIER_CITATION_PREFIXES.md`.
 *
 * WHY THIS FILE EXISTS — the ai_talent_stock retirement (§4)
 * ----------------------------------------------------------
 * `ai_talent_stock` in `scripts/bake-frontier-indicators.ts` was fabricated from
 * an "arXiv authors + LinkedIn proxy" that CANNOT EXIST: arXiv has no affiliation
 * field and LinkedIn has no API. The honest replacement is a triple, and each leg
 * must be labelled for what it actually counts:
 *
 *   GitHub Innovation Graph  geolocated ACCOUNTS, not residents. A floor for CUB
 *                            and VEN (VPN use), inflated by diaspora accounts.
 *   OpenAIRE / OpenAlex      PUBLICATIONS, not people; keyword/topic matched.
 *   ROR                      INSTITUTIONS REGISTERED IN ROR, not institutions
 *                            that exist — a low count is partly an engagement
 *                            artefact.
 *
 * Nothing here estimates a headcount. Where a source has no value for a country,
 * that country is ABSENT from the output. Where a source reports a real zero
 * (DOAJ: Belize, Guyana, Haiti, Jamaica, Suriname have no domestic OA journal;
 * OpenAlex: Suriname produced no frontier-AI work in 2024) the zero IS the value
 * and is published as one.
 *
 * HONESTY RULES ENFORCED IN CODE
 *   1. Every fetch asserts the BODY, never the status code (§7.1). DOAJ's wrong
 *      field path returns HTTP 200 / total 0; OpenAlex resolves a wrong topic id
 *      to a real but different topic; OpenAIRE echoes the parsed query back and
 *      it is asserted verbatim.
 *   2. No synthesised values. No interpolation, no regional proxy.
 *   3. Every indicator carries a per-country deep link to a specific record.
 *   4. Licence gate: every source wired here is redistribute:true (open / CC0 /
 *      CC-BY / share-alike). No cite-only source produces a value in this file.
 *
 * KNOWN DOWNSTREAM CONSTRAINT (read before wiring)
 *   `scripts/ingest-multisource.ts:175` drops any country series with fewer than
 *   two points. Several sources here are genuine SNAPSHOTS with no time
 *   dimension (ROR totals, DOAJ totals, Aqueduct baseline, GPPD 2021 vintage,
 *   Global Solar Atlas long-term averages, ORCID registry counts). They are
 *   emitted honestly as one-point series and are flagged in
 *   `SNAPSHOT_INDICATOR_IDS` below; the integrator must decide how to surface
 *   them. Padding them to two points would be fabrication and is not done.
 */

import * as XLSX from "xlsx";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

import {
  ISO3_COUNTRIES,
  ISO3_TO_ISO2,
  ISO2_TO_ISO3,
  type Adapter,
  type IndicatorData,
  type IndicatorSpec,
  type SeriesPoint,
  fetchBuffer,
  fetchJson,
  fetchText,
  mapLimit,
  parseCsv,
  sleep,
  toSeries,
} from "../lib";

// ─── Shared plumbing ────────────────────────────────────────────────────────

const OURS = new Set<string>(ISO3_COUNTRIES);
const POLITE_MAILTO = "hola@futuros.xyz";

/** Portuguese labels. `IndicatorSpec` has no PT field; the trilingual UI reads
 *  this map (ES + EN live on the spec itself). Keys are indicator ids. */
export const RESEARCH_ENERGY_LABELS_PT: Record<string, string> = {
  openaire_ai_publications: "Publicações sobre inteligência artificial (OpenAIRE)",
  github_repositories: "Repositórios públicos de software (estoque no fim do trimestre)",
  github_python_pusher_share: "Participação do Python na mistura de linguagens (GitHub)",
  ror_organizations_founded_cumulative:
    "Organizações de pesquisa registradas no ROR, por ano de fundação (acumulado)",
  ror_research_organizations: "Organizações de pesquisa registradas no ROR",
  ror_research_facilities: "Instalações de pesquisa registradas no ROR",
  openalex_frontier_ai_works: "Trabalhos em temas de fronteira de IA e robótica (OpenAlex)",
  doaj_oa_journals_cumulative:
    "Revistas de acesso aberto indexadas no DOAJ, por ano de início do acesso aberto (acumulado)",
  doaj_oa_journals: "Revistas de acesso aberto indexadas no DOAJ",
  orcid_records_higher_education:
    "Registros ORCID afiliados a instituições de ensino superior do país: registros do cadastro, não pesquisadores",
  gppd_clean_firm_capacity_mw: "Capacidade limpa e firme instalada (WRI GPPD, safra 2021)",
  gppd_total_capacity_mw: "Capacidade de geração instalada (WRI GPPD, safra 2021)",
  gppd_clean_firm_commissioned_cumulative:
    "Capacidade limpa e firme com ano de comissionamento registrado (acumulada)",
  aqueduct_water_stress_industrial:
    "Estresse hídrico de base, ponderação industrial (WRI Aqueduct 4.0)",
  aqueduct_water_stress_industrial_bau:
    "Estresse hídrico projetado, ponderação industrial, cenário tendencial",
  aqueduct_adm1_extreme_water_stress:
    "Unidades subnacionais com estresse hídrico industrial extremo",
  gsa_pvout_clean_firm_site:
    "Rendimento fotovoltaico específico no sítio da maior usina limpa e firme",
  gsa_air_temp_clean_firm_site:
    "Temperatura média do ar no sítio da maior usina limpa e firme",
};

/**
 * Indicators with no time dimension in the upstream source. Emitted as a single,
 * honest point; `ingest-multisource.ts` currently drops series shorter than two
 * points, so the integrator must handle these deliberately.
 */
export const SNAPSHOT_INDICATOR_IDS = [
  "ror_research_organizations",
  "ror_research_facilities",
  "doaj_oa_journals",
  "orcid_records_higher_education",
  "gppd_clean_firm_capacity_mw",
  "gppd_total_capacity_mw",
  "aqueduct_water_stress_industrial",
  "aqueduct_adm1_extreme_water_stress",
  "gsa_pvout_clean_firm_site",
  "gsa_air_temp_clean_firm_site",
] as const;

const CACHE_DIR = path.join(os.tmpdir(), "futuros-frontier-cache");

/**
 * Download a bulk archive once and keep it on disk, so a development run never
 * refetches 13 MB. Returns the local path, or null if the download did not
 * produce a real ZIP (asserted on the `PK` magic bytes, not on the status code —
 * the WRI CKAN link answers 302 and a client that does not follow it gets a
 * 1,275-byte HTML stub with a 200-looking shape).
 */
async function cachedZip(url: string, name: string, minBytes = 1_000_000): Promise<string | null> {
  const file = path.join(CACHE_DIR, name);
  try {
    const st = fs.statSync(file);
    if (st.size >= minBytes) return file;
  } catch {
    /* not cached */
  }
  const ab = await fetchBuffer(url, { timeoutMs: 240_000 });
  if (!ab) return null;
  const buf = Buffer.from(ab);
  if (buf.length < minBytes || buf[0] !== 0x50 || buf[1] !== 0x4b) {
    console.warn(`  [bulk] ${name}: ${buf.length} B and no ZIP signature — no values published`);
    return null;
  }
  try {
    fs.mkdirSync(CACHE_DIR, { recursive: true });
    fs.writeFileSync(file, buf);
  } catch (e) {
    console.warn(`  [bulk] could not cache ${name}: ${(e as Error).message}`);
    return null;
  }
  return file;
}

/** Build a byCountry map, dropping empty series. Never invents a country. */
function pack(raw: Map<string, Array<{ year: number; value: number }>>): Map<string, SeriesPoint[]> {
  const out = new Map<string, SeriesPoint[]>();
  for (const [iso3, pts] of raw) {
    const s = toSeries(pts);
    if (s.length) out.set(iso3, s);
  }
  return out;
}

// ════════════════════════════════════════════════════════════════════════════
// 1. OPENAIRE_GRAPH — frontier-keyword publications per country per year
//    licence share-alike (CC BY-SA 4.0 service content) · redistribute:true
//    prefix `openaire-` · SourceKey OPENAIRE_GRAPH
// ════════════════════════════════════════════════════════════════════════════
//
// The legacy /search API answers keyless and, at size=0, returns a header-only
// body carrying `total`. It ALSO echoes the parsed Solr query back in
// header.query.$ — the only way to prove the country and the year window were
// actually applied rather than silently dropped (§7.1). Both are asserted.
//
// Framing: this is an ENGLISH-PHRASE, full-text keyword match. Per the record's
// own gotcha, `"artificial intelligence"` / `"inteligencia artificial"` /
// `"inteligência artificial"` return non-overlapping sets, so this is a floor on
// the English-language slice and must never be described as "AI research output".
// Counts are also upper bounds within that slice (imperfect cross-repository
// dedup). Both caveats travel in the label.

const OPENAIRE_KEYWORD = "artificial intelligence";
const OPENAIRE_FIRST_YEAR = 2015;
const OPENAIRE_LAST_YEAR = 2025; // 2026 is still accruing; a partial year is not a trend point.

interface OpenAireEnvelope {
  response?: {
    header?: {
      query?: { $?: string };
      total?: { $?: number | string };
    };
  };
}

async function openaireCount(iso2: string, year: number): Promise<number | null> {
  const url =
    `https://api.openaire.eu/search/publications?country=${iso2}` +
    `&keywords=${encodeURIComponent(`"${OPENAIRE_KEYWORD}"`)}` +
    `&fromDateAccepted=${year}-01-01&toDateAccepted=${year}-12-31` +
    `&size=0&format=json`;
  const json = await fetchJson<OpenAireEnvelope>(url, { timeoutMs: 45_000, retries: 2 });
  const header = json?.response?.header;
  const echoed = header?.query?.$;
  const total = header?.total?.$;
  // ── assert the BODY, not the status code ──
  if (typeof echoed !== "string") return null;
  if (!echoed.includes(`country exact "${iso2}"`)) return null; // country filter dropped
  if (!echoed.includes(`${year}-01-01 ${year}-12-31`)) return null; // year window dropped
  // TYPE TRAP, found by probe 2026-08-23 and worth its own line: OpenAIRE
  // serialises a NON-ZERO total as a JSON number (`{"$":6}`) and a ZERO as a
  // JSON string (`{"$":"0"}`). A `typeof === "number"` guard therefore rejects
  // every real zero and republishes it as absence — the exact inversion of the
  // honesty rule, and it silently cost Belize ten of eleven years and Suriname
  // all but one before it was caught. Coerce, then require finite.
  if (typeof total !== "number" && typeof total !== "string") return null;
  const n = Number(total);
  if (!Number.isFinite(n) || n < 0) return null;
  return n;
}

const openaireSpec: IndicatorSpec = {
  id: "openaire_ai_publications",
  label_es:
    'Publicaciones sobre inteligencia artificial (OpenAIRE, coincidencia de la frase inglesa "artificial intelligence")',
  label_en:
    'Artificial-intelligence publications (OpenAIRE, English-phrase "artificial intelligence" match)',
  unit: "publicaciones",
  good_direction: "up",
  pillars: ["innovacion-soberania-tecnologica", "educacion"],
  source_key: "OPENAIRE_GRAPH",
  source_name: "OpenAIRE Graph",
  citation_prefix: "openaire-ai-publications",
  source_url: (iso3) => {
    const iso2 = ISO3_TO_ISO2[iso3] ?? "";
    return (
      `https://explore.openaire.eu/search/find/research-outcomes` +
      `?keyword=${encodeURIComponent(`"${OPENAIRE_KEYWORD}"`)}&country=%22${iso2}%22`
    );
  },
};

export const adapterOpenAireFrontier: Adapter = {
  name: "OpenAIRE Graph — frontier keyword publications",
  run: async () => {
    const years: number[] = [];
    for (let y = OPENAIRE_FIRST_YEAR; y <= OPENAIRE_LAST_YEAR; y++) years.push(y);
    const raw = new Map<string, Array<{ year: number; value: number }>>();

    // Gentle: 3 countries in flight, one year at a time inside a country, with a
    // short pause between calls. ~275 calls, ~0.7 s each.
    await mapLimit([...ISO3_COUNTRIES], 3, async (iso3) => {
      const iso2 = ISO3_TO_ISO2[iso3];
      if (!iso2) return;
      const pts: Array<{ year: number; value: number }> = [];
      for (const year of years) {
        const n = await openaireCount(iso2, year);
        if (n != null) pts.push({ year, value: n }); // a real 0 is a value; a null is absence
        await sleep(120);
      }
      if (pts.length) raw.set(iso3, pts);
    });

    const byCountry = pack(raw);
    if (!byCountry.size) return [];
    return [{ spec: openaireSpec, byCountry }];
  },
};

// ════════════════════════════════════════════════════════════════════════════
// 2. GITHUB_INNOVATION_GRAPH — the applied technical workforce
//    licence CC0 · redistribute:true · prefix `github-` · SourceKey GITHUB
// ════════════════════════════════════════════════════════════════════════════
//
// NOT RE-IMPLEMENTED HERE: `github_developers` and `github_git_pushes` already
// ship from `adapterGitHub` in `scripts/sources/adapters.ts`. Per repo rule 4
// (don't re-implement what is already upstream) this module adds only the two
// series that adapter does NOT cover — repositories created, and the Python
// share of pushers, which is the defensible open AI-adoption proxy.
//
// developers.csv IS the honest ai_talent_stock replacement and it is already
// wired; see the verification note in the harness report rather than a duplicate
// indicator here.
//
// §7.4 gotcha: the country code is the SECOND column (`developers,iso2_code,
// year,quarter`) — a naive `^BR,` grep matches nothing and renders absence by
// parser error. Rows also include non-country aggregates (US is a country, EU is
// not) so the ISO2→ISO3 map is the filter.

const GH_BASE = "https://raw.githubusercontent.com/github/innovationgraph/main/data";

/** Latest quarter per (country, year) — the house method in adapters.ts. */
function ghLatestQuarterPerYear(
  rows: Record<string, string>[],
  valueField: string,
): Map<string, Array<{ year: number; value: number }>> {
  const byIso = new Map<string, Map<number, { q: number; v: number }>>();
  for (const r of rows) {
    const iso3 = ISO2_TO_ISO3[r.iso2_code];
    if (!iso3 || !OURS.has(iso3)) continue;
    const year = parseInt(r.year, 10);
    const q = parseInt(r.quarter, 10);
    const v = Number(r[valueField]);
    if (!Number.isFinite(year) || !Number.isFinite(q) || !Number.isFinite(v)) continue;
    const m = byIso.get(iso3) ?? new Map<number, { q: number; v: number }>();
    const prev = m.get(year);
    if (!prev || q > prev.q) m.set(year, { q, v });
    byIso.set(iso3, m);
  }
  const out = new Map<string, Array<{ year: number; value: number }>>();
  for (const [iso3, m] of byIso) {
    out.set(
      iso3,
      [...m.entries()].map(([year, x]) => ({ year, value: x.v })),
    );
  }
  return out;
}

// GitHub's own datasheet, verbatim: "Repositories: the number of software
// projects in a given economy based on the mode location of all repository
// members with triage and above access, AS OF THE LAST DATE OF EACH QUARTER …
// this count includes repositories that may no longer be actively developed."
// It is a STOCK of public projects, not a flow of new ones — labelled as such.
const githubReposSpec: IndicatorSpec = {
  id: "github_repositories",
  label_es:
    "Repositorios públicos de software (stock al cierre del trimestre, ubicación modal de sus integrantes)",
  label_en:
    "Public software repositories (stock at quarter close, by the modal location of their members)",
  unit: "repositorios",
  good_direction: "up",
  pillars: ["innovacion-soberania-tecnologica", "trabajo-economia"],
  source_key: "GITHUB",
  source_name: "GitHub Innovation Graph",
  citation_prefix: "github-repositories",
  source_url: (iso3) =>
    ISO3_TO_ISO2[iso3]
      ? `https://innovationgraph.github.com/economies/${ISO3_TO_ISO2[iso3]}`
      : "https://innovationgraph.github.com/global-metrics/repositories",
};

// "Programming languages: the number of unique developers in each economy who
// made at least one git push to a repository with a given programming language
// during each quarter" — GitHub's datasheet. A developer who pushes three
// languages is counted three times, so the denominator here is language-pusher
// records, not people. The share is exact for what it measures and is labelled
// as the language mix, never as "share of developers".
const githubPythonSpec: IndicatorSpec = {
  id: "github_python_pusher_share",
  label_es:
    "Participación de Python en la mezcla de lenguajes (personas que hicieron push, sumadas por lenguaje): proxy abierto de adopción de IA",
  label_en:
    "Python share of the language mix (developers who pushed, counted per language): the open AI-adoption proxy",
  unit: "%",
  good_direction: "up",
  pillars: ["innovacion-soberania-tecnologica", "educacion"],
  source_key: "GITHUB",
  source_name: "GitHub Innovation Graph",
  citation_prefix: "github-python-pusher-share",
  source_url: (iso3) =>
    ISO3_TO_ISO2[iso3]
      ? `https://innovationgraph.github.com/economies/${ISO3_TO_ISO2[iso3]}`
      : "https://innovationgraph.github.com/global-metrics/programming-languages",
};

export const adapterGithubInnovationGraph: Adapter = {
  name: "GitHub Innovation Graph — repositories + language mix",
  run: async () => {
    const out: IndicatorData[] = [];

    const reposCsv = await fetchText(`${GH_BASE}/repositories.csv`, { timeoutMs: 90_000 });
    if (reposCsv && reposCsv.startsWith("repositories,iso2_code,year,quarter")) {
      const byCountry = pack(ghLatestQuarterPerYear(parseCsv(reposCsv), "repositories"));
      if (byCountry.size) out.push({ spec: githubReposSpec, byCountry });
    }

    // languages.csv: num_pushers,language,language_type,iso2_code,year,quarter
    //
    // §7.5 FRAMING RULE, enforced in code: GitHub suppresses rows below its own
    // reporting threshold. Belize and Suriname report only 3–4 languages in
    // 2026 Q1 and NO Python row at all — that is "Python never rises above
    // GitHub's reporting threshold", NOT "nobody writes Python". A quarter with
    // no Python row therefore yields NO POINT, never a 0%.
    const langCsv = await fetchText(`${GH_BASE}/languages.csv`, { timeoutMs: 180_000 });
    if (langCsv && langCsv.startsWith("num_pushers,language,language_type,iso2_code,year,quarter")) {
      const rows = parseCsv(langCsv);
      // key: iso3|year|quarter → { python, total, hasPython }
      const agg = new Map<string, { python: number; total: number; hasPython: boolean }>();
      for (const r of rows) {
        const iso3 = ISO2_TO_ISO3[r.iso2_code];
        if (!iso3 || !OURS.has(iso3)) continue;
        const year = parseInt(r.year, 10);
        const q = parseInt(r.quarter, 10);
        const n = Number(r.num_pushers);
        if (!Number.isFinite(year) || !Number.isFinite(q) || !Number.isFinite(n)) continue;
        const k = `${iso3}|${year}|${q}`;
        const cur = agg.get(k) ?? { python: 0, total: 0, hasPython: false };
        cur.total += n;
        if (r.language === "Python") {
          cur.python += n;
          cur.hasPython = true;
        }
        agg.set(k, cur);
      }
      // Keep the latest quarter of each year.
      const byIso = new Map<string, Map<number, { q: number; v: number }>>();
      for (const [k, v] of agg) {
        if (v.total <= 0 || !v.hasPython) continue; // suppressed ≠ zero
        const [iso3, ys, qs] = k.split("|");
        const year = Number(ys);
        const q = Number(qs);
        const share = (v.python / v.total) * 100;
        const m = byIso.get(iso3) ?? new Map<number, { q: number; v: number }>();
        const prev = m.get(year);
        if (!prev || q > prev.q) m.set(year, { q, v: share });
        byIso.set(iso3, m);
      }
      const raw = new Map<string, Array<{ year: number; value: number }>>();
      for (const [iso3, m] of byIso) {
        raw.set(iso3, [...m.entries()].map(([year, x]) => ({ year, value: x.v })));
      }
      const byCountry = pack(raw);
      if (byCountry.size) out.push({ spec: githubPythonSpec, byCountry });
    }

    return out;
  },
};

// ════════════════════════════════════════════════════════════════════════════
// 3. ROR — the institutional denominator and the join key
//    licence CC0 · redistribute:true · prefix `ror-` · SourceKey ROR
// ════════════════════════════════════════════════════════════════════════════
//
// WHY THE ZENODO DUMP AND NOT THE REST API — a measured defect, not a taste.
// `api.ror.org/v2/organizations?filter=country.country_code:BR,types:education`
// declares `number_of_results: 569` and serves 569 rows across its 20-row pages,
// but only **461 of them are distinct**: 108 organisations come back twice and
// 108 are never served at all. Reproduced identically on two consecutive sweeps
// (2026-08-23), so it is deterministic, not a transient. Paging the REST API
// therefore silently loses a fifth of every large country — and the loss lands
// in `established` (the founding curve) and in the ORCID institution list.
//
// The record's own note points at the fix ("full dumps on Zenodo for bulk
// backfill"), so the sweep resolves the NEWEST ROR data dump from the Zenodo
// community API and reads its CSV. Validated against the REST facets, which are
// exact even though its paging is not: BRA 2,087 total / 569 education / 140
// facility, MEX 974 / 687 / 72, ARG 510 / 165 / 135, COL 442 / 223 / 13, BLZ 6.
//
// §7.1-class gotcha kept from the API path: the FILTER PATH DOES NOT MIRROR THE
// RESPONSE PATH — the dump's country column is
// `locations.geonames_details.country_code`. The dump also carries `inactive`
// and `withdrawn` organisations that the API hides by default (1,595 + 1,409
// worldwide), so `status == "active"` is filtered explicitly.
//
// Framing rule (§7.5): these are organisations REGISTERED IN ROR. A low count
// for a small country is partly a registration artefact, never "institutions
// that exist".

export interface RorCountrySnapshot {
  total: number;
  facilities: number;
  /** ROR ids of `education`-type organisations — the ORCID driver list. */
  educationIds: string[];
  /** Founding years actually present on the records. */
  established: number[];
}

interface ZenodoRecord {
  metadata?: { publication_date?: string };
  files?: Array<{ key?: string; links?: { self?: string } }>;
}

/** Newest ROR data dump on Zenodo → the local CSV path. */
async function rorDumpCsv(): Promise<string | null> {
  const idx = await fetchJson<{ hits?: { hits?: ZenodoRecord[] } }>(
    "https://zenodo.org/api/communities/ror-data/records?sort=newest&size=5",
    { timeoutMs: 60_000 },
  );
  const hits = idx?.hits?.hits;
  if (!Array.isArray(hits) || !hits.length) {
    console.warn("  [ror] Zenodo community listing returned no records");
    return null;
  }
  let url: string | null = null;
  let name = "";
  for (const h of hits) {
    const f = (h.files ?? []).find((x) => (x.key ?? "").endsWith("-ror-data.zip"));
    if (f?.links?.self && f.key) {
      url = f.links.self;
      name = f.key;
      break;
    }
  }
  if (!url) {
    console.warn("  [ror] no *-ror-data.zip in the newest Zenodo records");
    return null;
  }
  const zipPath = await cachedZip(url, name, 10_000_000);
  if (!zipPath) return null;
  const { execFileSync } = await import("node:child_process");
  const outDir = path.join(CACHE_DIR, "ror-dump");
  try {
    const listing = execFileSync("unzip", ["-Z1", zipPath], { encoding: "utf8" })
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);
    const csvName = listing.find((n) => n.endsWith(".csv"));
    if (!csvName) {
      console.warn(`  [ror] no CSV inside ${name}`);
      return null;
    }
    const csvPath = path.join(outDir, csvName);
    try {
      if (fs.statSync(csvPath).size > 1_000_000) return csvPath;
    } catch {
      /* not extracted yet */
    }
    execFileSync("unzip", ["-o", "-q", zipPath, csvName, "-d", outDir], {
      maxBuffer: 64 * 1024 * 1024,
    });
    return csvPath;
  } catch (e) {
    console.warn(`  [ror] unzip failed: ${(e as Error).message}`);
    return null;
  }
}

async function rorSweep(): Promise<Map<string, RorCountrySnapshot>> {
  const out = new Map<string, RorCountrySnapshot>();
  const csvPath = await rorDumpCsv();
  if (!csvPath) return out;
  const rows = parseCsv(fs.readFileSync(csvPath, "utf8"));
  // ── assert the BODY: the columns this adapter actually reads ──
  const need = ["id", "established", "status", "types", "locations.geonames_details.country_code"];
  const header = rows.length ? Object.keys(rows[0]) : [];
  for (const c of need) {
    if (!header.includes(c)) {
      console.warn(`  [ror] dump is missing column ${c} — no values published`);
      return out;
    }
  }
  const thisYear = new Date().getUTCFullYear();
  const acc = new Map<string, RorCountrySnapshot>();
  for (const iso3 of ISO3_COUNTRIES) {
    acc.set(iso3, { total: 0, facilities: 0, educationIds: [], established: [] });
  }
  for (const r of rows) {
    if (r.status !== "active") continue;
    const iso3 = ISO2_TO_ISO3[r["locations.geonames_details.country_code"]];
    if (!iso3 || !OURS.has(iso3)) continue;
    const s = acc.get(iso3)!;
    s.total += 1;
    const types = (r.types || "").split(";").map((t) => t.trim());
    if (types.includes("facility")) s.facilities += 1;
    if (types.includes("education") && r.id) s.educationIds.push(r.id);
    const est = Number(r.established);
    if (Number.isFinite(est) && est > 1000 && est <= thisYear) s.established.push(est);
  }
  for (const [iso3, s] of acc) {
    // Every one of the 25 appears in the dump; a country with a real 0 would be
    // published as 0. A country absent from the dump entirely is dropped.
    if (s.total > 0) out.set(iso3, s);
  }
  return out;
}

let rorCache: Promise<Map<string, RorCountrySnapshot>> | null = null;
function rorSweepOnce(): Promise<Map<string, RorCountrySnapshot>> {
  if (!rorCache) rorCache = rorSweep();
  return rorCache;
}

const ROR_SNAPSHOT_YEAR = new Date().getUTCFullYear();

const rorFoundingSpec: IndicatorSpec = {
  id: "ror_organizations_founded_cumulative",
  label_es:
    "Organizaciones de investigación registradas en ROR con año de fundación ≤ año (acumulado)",
  label_en:
    "ROR-registered research organisations founded on or before the year (cumulative)",
  unit: "organizaciones",
  good_direction: "up",
  pillars: ["innovacion-soberania-tecnologica", "educacion"],
  source_key: "ROR",
  source_name: "ROR · Research Organization Registry",
  citation_prefix: "ror-organizations-founded",
  source_url: (iso3) =>
    `https://ror.org/search?query=&filter=country.country_code:${ISO3_TO_ISO2[iso3] ?? ""}`,
};

const rorTotalSpec: IndicatorSpec = {
  id: "ror_research_organizations",
  snapshot: true, // one observation IS the series (see IndicatorSpec.snapshot)
  label_es: "Organizaciones de investigación registradas en ROR",
  label_en: "Research organisations registered in ROR",
  unit: "organizaciones",
  good_direction: "up",
  pillars: ["innovacion-soberania-tecnologica", "educacion"],
  source_key: "ROR",
  source_name: "ROR · Research Organization Registry",
  citation_prefix: "ror-research-organizations",
  source_url: (iso3) =>
    `https://ror.org/search?query=&filter=country.country_code:${ISO3_TO_ISO2[iso3] ?? ""}`,
};

const rorFacilitySpec: IndicatorSpec = {
  id: "ror_research_facilities",
  snapshot: true, // one observation IS the series (see IndicatorSpec.snapshot)
  label_es: "Instalaciones de investigación registradas en ROR (proxy de laboratorio de frontera)",
  label_en: "Research facilities registered in ROR (frontier-lab inventory proxy)",
  unit: "instalaciones",
  good_direction: "up",
  pillars: ["innovacion-soberania-tecnologica", "infraestructura"],
  source_key: "ROR",
  source_name: "ROR · Research Organization Registry",
  citation_prefix: "ror-research-facilities",
  source_url: (iso3) =>
    `https://ror.org/search?query=&filter=country.country_code:${ISO3_TO_ISO2[iso3] ?? ""},types:facility`,
};

export const adapterRor: Adapter = {
  name: "ROR — research organisations, facilities, founding curve",
  run: async () => {
    const snap = await rorSweepOnce();
    if (!snap.size) return [];

    // Founding curve: cumulative count of ROR-registered organisations whose
    // record carries a founding year. Organisations with no `established` are
    // excluded, so the final value is BELOW the registered total by design —
    // that is why it is a separate indicator with its own wording.
    const foundingRaw = new Map<string, Array<{ year: number; value: number }>>();
    const totalRaw = new Map<string, Array<{ year: number; value: number }>>();
    const facilityRaw = new Map<string, Array<{ year: number; value: number }>>();

    for (const [iso3, s] of snap) {
      totalRaw.set(iso3, [{ year: ROR_SNAPSHOT_YEAR, value: s.total }]);
      facilityRaw.set(iso3, [{ year: ROR_SNAPSHOT_YEAR, value: s.facilities }]);
      if (!s.established.length) continue;
      const sorted = [...s.established].sort((a, b) => a - b);
      const startDecade = Math.floor(sorted[0] / 10) * 10;
      const pts: Array<{ year: number; value: number }> = [];
      for (let y = startDecade; y <= ROR_SNAPSHOT_YEAR; y += 10) {
        pts.push({ year: y, value: sorted.filter((e) => e <= y).length });
      }
      // Always close on the present so the latest point is the true cumulative.
      pts.push({ year: ROR_SNAPSHOT_YEAR, value: sorted.length });
      if (pts.length >= 2) foundingRaw.set(iso3, pts);
    }

    const out: IndicatorData[] = [];
    const founding = pack(foundingRaw);
    if (founding.size) out.push({ spec: rorFoundingSpec, byCountry: founding });
    const totals = pack(totalRaw);
    if (totals.size) out.push({ spec: rorTotalSpec, byCountry: totals });
    const facilities = pack(facilityRaw);
    if (facilities.size) out.push({ spec: rorFacilitySpec, byCountry: facilities });
    return out;
  },
};

// ════════════════════════════════════════════════════════════════════════════
// 4. OPENALEX_FRONTIER_TOPICS — frontier output, with the zeros published
//    licence CC0 · redistribute:true · prefix `oa-frontier-`
// ════════════════════════════════════════════════════════════════════════════
//
// §7.1: a wrong topic id resolves to a REAL BUT WRONG topic and returns
// plausible counts (T10362 is Biblical Studies). Every topic's display_name is
// therefore asserted against the expected string before a single count is read;
// a mismatch aborts the adapter rather than publishing a mislabelled number.
//
// §5.2 / record gotcha: `group_by` OMITS zero groups. A country missing from a
// SUCCESSFUL group_by response is a fetched zero and is published as 0 — but
// only when the response itself proves it is complete (meta.count > 0 and a
// plausible number of country groups). A failed call yields NOTHING for that
// year, never a row of zeros.
//
// The filter is `institutions.country_code` (where the institution sits), NOT
// `authorships.countries` (author-declared). The two answer different questions
// and mixing them silently changes the number; the choice travels in the label.

const OA_FRONTIER_TOPICS: Array<{ id: string; display_name: string }> = [
  { id: "T10036", display_name: "Advanced Neural Network Applications" },
  { id: "T12026", display_name: "Explainable Artificial Intelligence (XAI)" },
  { id: "T11636", display_name: "Artificial Intelligence in Healthcare and Education" },
  { id: "T10653", display_name: "Robot Manipulation and Learning" },
  { id: "T10191", display_name: "Robotics and Sensor-Based Localization" },
];
const OA_FIRST_YEAR = 2015;
const OA_LAST_YEAR = 2025;
const OA_TOPIC_FILTER = OA_FRONTIER_TOPICS.map((t) => t.id).join("|");

async function assertOpenAlexTopics(): Promise<boolean> {
  for (const t of OA_FRONTIER_TOPICS) {
    const j = await fetchJson<{ id?: string; display_name?: string }>(
      `https://api.openalex.org/topics/${t.id}?mailto=${POLITE_MAILTO}`,
      { timeoutMs: 30_000 },
    );
    if (!j || j.display_name !== t.display_name) {
      console.warn(
        `  [openalex] topic ${t.id} display_name is ${JSON.stringify(j?.display_name)}, ` +
          `expected ${JSON.stringify(t.display_name)} — aborting rather than publishing a wrong topic`,
      );
      return false;
    }
    await sleep(120);
  }
  return true;
}

const openalexFrontierSpec: IndicatorSpec = {
  id: "openalex_frontier_ai_works",
  label_es:
    "Trabajos en temas de frontera de IA y robótica (OpenAlex, por país de la institución)",
  label_en:
    "Works on frontier AI and robotics topics (OpenAlex, by institution country)",
  unit: "trabajos",
  good_direction: "up",
  pillars: ["innovacion-soberania-tecnologica", "educacion"],
  source_key: "OPENALEX_FRONTIER_TOPICS",
  source_name: "OpenAlex · corte de temas de frontera",
  citation_prefix: "oa-frontier-ai-works",
  source_url: (iso3, year) =>
    `https://openalex.org/works?filter=topics.id:${OA_TOPIC_FILTER},` +
    `institutions.country_code:${ISO3_TO_ISO2[iso3] ?? ""}` +
    (year ? `,publication_year:${year}` : ""),
};

export const adapterOpenAlexFrontier: Adapter = {
  name: "OpenAlex — frontier AI & robotics topics",
  run: async () => {
    if (!(await assertOpenAlexTopics())) return [];
    const raw = new Map<string, Array<{ year: number; value: number }>>();

    for (let year = OA_FIRST_YEAR; year <= OA_LAST_YEAR; year++) {
      const j = await fetchJson<{
        meta?: { count?: number };
        group_by?: Array<{ key?: string; count?: number }>;
      }>(
        `https://api.openalex.org/works?filter=topics.id:${OA_TOPIC_FILTER},` +
          `publication_year:${year}&group_by=institutions.country_code&mailto=${POLITE_MAILTO}`,
        { timeoutMs: 45_000 },
      );
      // ── assert the BODY: a complete grouping, not an empty or truncated one ──
      const groups = j?.group_by;
      if (!j || typeof j.meta?.count !== "number" || !Array.isArray(groups)) continue;
      if (j.meta.count <= 0 || groups.length < 20) continue; // not a credible world grouping

      const present = new Map<string, number>();
      for (const g of groups) {
        // §7.4: OpenAlex group_by keys are FULL URLs — split on "/".
        const iso2 = String(g.key ?? "").split("/").pop() ?? "";
        const iso3 = ISO2_TO_ISO3[iso2];
        if (!iso3 || !OURS.has(iso3)) continue;
        if (typeof g.count !== "number") continue;
        present.set(iso3, g.count);
      }
      for (const iso3 of ISO3_COUNTRIES) {
        // Absent from a proven-complete grouping = a fetched zero, which is a value.
        const v = present.get(iso3) ?? 0;
        const arr = raw.get(iso3) ?? [];
        arr.push({ year, value: v });
        raw.set(iso3, arr);
      }
      await sleep(200);
    }

    const byCountry = pack(raw);
    if (!byCountry.size) return [];
    return [{ spec: openalexFrontierSpec, byCountry }];
  },
};

// ════════════════════════════════════════════════════════════════════════════
// 5. DOAJ — open-access publishing infrastructure (a regional ASSET)
//    licence CC BY-SA 4.0 (journal metadata) · redistribute:true · prefix `doaj-`
// ════════════════════════════════════════════════════════════════════════════
//
// §7.1, the sharpest silent-failure trap in this lane: the field path
// `bibjson.publisher.country` works, while a plain `country` returns HTTP 200
// with `total: 0` — a SILENT FALSE ZERO. DOAJ echoes the parsed query back in
// the `query` field, so the echo is asserted on every call. Re-probed live
// 2026-08-23: `country:BR` → total 0; `bibjson.publisher.country:BR` → 1393.
//
// Framing: `publisher.country` is where the PUBLISHER sits, which for a few
// regional journals differs from the editorial board.

interface DoajPage {
  total?: number;
  query?: string;
  results?: Array<{ bibjson?: { oa_start?: number } }>;
}

const doajTotalSpec: IndicatorSpec = {
  id: "doaj_oa_journals",
  snapshot: true, // one observation IS the series (see IndicatorSpec.snapshot)
  label_es: "Revistas de acceso abierto indexadas en DOAJ (país del editor)",
  label_en: "Open-access journals indexed in DOAJ (publisher country)",
  unit: "revistas",
  good_direction: "up",
  pillars: ["educacion", "innovacion-soberania-tecnologica", "cohesion-social-inclusion"],
  source_key: "DOAJ",
  source_name: "DOAJ · Directory of Open Access Journals",
  citation_prefix: "doaj-oa-journals",
  source_url: (iso3) =>
    `https://doaj.org/search/journals?source=` +
    encodeURIComponent(
      JSON.stringify({
        query: { term: { "bibjson.publisher.country": ISO3_TO_ISO2[iso3] ?? "" } },
      }),
    ),
};

const doajCumulativeSpec: IndicatorSpec = {
  id: "doaj_oa_journals_cumulative",
  label_es:
    "Revistas de acceso abierto indexadas en DOAJ por año de inicio del acceso abierto (acumulado)",
  label_en:
    "DOAJ-indexed open-access journals by the year open access began (cumulative)",
  unit: "revistas",
  good_direction: "up",
  pillars: ["educacion", "innovacion-soberania-tecnologica", "cohesion-social-inclusion"],
  source_key: "DOAJ",
  source_name: "DOAJ · Directory of Open Access Journals",
  citation_prefix: "doaj-oa-journals-cumulative",
  source_url: doajTotalSpec.source_url,
};

const DOAJ_SNAPSHOT_YEAR = new Date().getUTCFullYear();
/** Cut years for the cumulative curve — one bounded range query each. */
const DOAJ_CUT_YEARS = [1990, 1995, 2000, 2005, 2010, 2015, 2020, DOAJ_SNAPSHOT_YEAR];

export const adapterDoaj: Adapter = {
  name: "DOAJ — open-access journals per country",
  run: async () => {
    const totalRaw = new Map<string, Array<{ year: number; value: number }>>();
    const cumulRaw = new Map<string, Array<{ year: number; value: number }>>();

    await mapLimit([...ISO3_COUNTRIES], 3, async (iso3) => {
      const iso2 = ISO3_TO_ISO2[iso3];
      if (!iso2) return;
      const field = "bibjson.publisher.country";
      const base = `https://doaj.org/api/search/journals/${encodeURIComponent(`${field}:${iso2}`)}`;

      const head = await fetchJson<DoajPage>(`${base}?pageSize=1`, { timeoutMs: 45_000 });
      // ── assert the ECHOED query, not the status code ──
      if (!head || typeof head.total !== "number") return;
      if (head.query !== `${field}:${iso2}`) {
        console.warn(`  [doaj] echoed query ${JSON.stringify(head.query)} != ${field}:${iso2}`);
        return;
      }
      totalRaw.set(iso3, [{ year: DOAJ_SNAPSHOT_YEAR, value: head.total }]);
      if (head.total === 0) return; // a real zero: no domestic OA publishing capacity

      // The cumulative curve is asked of DOAJ directly — one bounded range query
      // per cut year — and NOT built by paging the records. `page=11` at
      // pageSize=100 returns HTTP 400, so record paging silently truncates every
      // country above 1,000 journals: Brazil would have reported 1,000 of its
      // 1,393, a fetch limit rendered as a data point. Open-ended ranges
      // (`[* TO Y]`) are rejected by DOAJ, so the lower bound is an explicit 1800.
      const pts: Array<{ year: number; value: number }> = [];
      for (const cut of DOAJ_CUT_YEARS) {
        const q = `${field}:${iso2} AND bibjson.oa_start:[1800 TO ${cut}]`;
        const pg = await fetchJson<DoajPage>(
          `https://doaj.org/api/search/journals/${encodeURIComponent(q)}?pageSize=1`,
          { timeoutMs: 45_000 },
        );
        if (!pg || typeof pg.total !== "number" || pg.query !== q) continue; // assert the echo
        pts.push({ year: cut, value: pg.total });
        await sleep(150);
      }
      if (pts.length >= 2) cumulRaw.set(iso3, pts);
    });

    const out: IndicatorData[] = [];
    const cumul = pack(cumulRaw);
    if (cumul.size) out.push({ spec: doajCumulativeSpec, byCountry: cumul });
    const totals = pack(totalRaw);
    if (totals.size) out.push({ spec: doajTotalSpec, byCountry: totals });
    return out;
  },
};

// ════════════════════════════════════════════════════════════════════════════
// 6. ORCID_PUBLIC — researcher registry, driven from the ROR institution list
//    licence CC0 (Public Data File) · redistribute:true · prefix `orcid-`
// ════════════════════════════════════════════════════════════════════════════
//
// ORCID has NO COUNTRY FILTER (§7.4). The only exact route is `ror-org-id` with
// an OR set of a country's ROR ids, which returns a DEDUPLICATED `num-found`
// (verified 2026-08-23: UNAM 17,574 + a second Mexican org 7,712 = 25,286 summed
// vs 25,258 for the OR query — 28 researchers appear at both).
//
// THE LIMIT THAT SHAPES THIS ADAPTER, measured rather than assumed: 7,163 bytes
// answers 200; 7,815 answers 400; 8,520 and above answer 414 URI Too Long.
// Brazil's 569 higher-education ROR ids produce a 26.8 KB URL. Encoding the
// separators as `+` rather than `%20` saves ~4 bytes per institution and is what
// brings Argentina's 165-institution query (7,815 → 7,163) inside the limit.
// Chunking and SUMMING the chunks is catastrophic double counting — measured for
// Brazil at 565,365 across four chunks — so it is NOT done. A country whose
// institution list does not fit in ONE request is ABSENT from this indicator,
// and the reason is printed. Absence is never rendered as a zero.
//
// PRIVACY (a requirement, not a style note): only aggregate counts are read and
// stored; `rows=0` is sent so no researcher roster is ever retrieved.
//
// FRAMING — the trap this indicator sets, verified rather than assumed. Only
// PUBLIC-visibility ORCID data is searchable, so every count is a FLOOR for the
// public slice — but it is NOT a researcher count, and the numbers say so
// loudly. Peru returns 389,446 against Chile's 41,252, and a per-institution
// sweep shows why: Universidad César Vallejo alone carries 118,268 ORCID
// records, because Peruvian universities require an ORCID iD of degree and
// thesis candidates. This measures a country's ORCID REGISTRATION POLICY at
// least as much as its research base, and is cross-country comparable only with
// that caveat stated. The label carries "registros del padrón, no personas
// investigadoras".

/** Bytes. 7,163 answered 200 and 7,815 answered 400 on 2026-08-23. */
const ORCID_URL_BUDGET = 7300;

function orcidQueryUrl(rorIds: string[], rows = 0): string {
  const q = `ror-org-id:(${rorIds.map((i) => `"${i}"`).join(" OR ")})`;
  // `+` is a legal space in a query string and saves two bytes per separator —
  // enough headroom to bring Argentina inside the request-line limit.
  const encoded = encodeURIComponent(q).replace(/%20/g, "+");
  return `https://pub.orcid.org/v3.0/expanded-search/?q=${encoded}&rows=${rows}`;
}

const ORCID_SNAPSHOT_YEAR = new Date().getUTCFullYear();

export const adapterOrcid: Adapter = {
  name: "ORCID Public API — records at ROR higher-education institutions",
  run: async () => {
    const snap = await rorSweepOnce();
    if (!snap.size) return [];

    const raw = new Map<string, Array<{ year: number; value: number }>>();
    const skipped: string[] = [];
    const urlByIso = new Map<string, string>();

    for (const iso3 of ISO3_COUNTRIES) {
      const s = snap.get(iso3);
      if (!s) continue;
      if (!s.educationIds.length) {
        // ROR answered, and the country has no education-type organisation
        // registered. That is a fetched zero on the DRIVER list, not on ORCID —
        // so nothing is published rather than a false 0.
        skipped.push(`${iso3} (no ROR education organisations)`);
        continue;
      }
      const url = orcidQueryUrl(s.educationIds);
      if (url.length > ORCID_URL_BUDGET) {
        skipped.push(
          `${iso3} (${s.educationIds.length} institutions → ${url.length}-byte URL exceeds the ` +
            `~8 KB request-line limit; chunk-summing would double count)`,
        );
        continue;
      }
      const j = await fetchJson<{ "num-found"?: number }>(url, { timeoutMs: 60_000, retries: 1 });
      const n = j?.["num-found"];
      if (typeof n !== "number" || !Number.isFinite(n)) {
        // A refused or malformed response is absence, never a zero.
        skipped.push(`${iso3} (ORCID returned no usable body for the ${url.length}-byte query)`);
        continue;
      }
      raw.set(iso3, [{ year: ORCID_SNAPSHOT_YEAR, value: n }]);
      urlByIso.set(iso3, url);
      await sleep(250);
    }
    if (skipped.length) {
      console.warn(`  [orcid] no value published for: ${skipped.join("; ")}`);
    }

    const byCountry = pack(raw);
    if (!byCountry.size) return [];
    return [
      {
        spec: {
          id: "orcid_records_higher_education",
          snapshot: true, // one observation IS the series (see IndicatorSpec.snapshot)
          label_es:
            "Registros ORCID afiliados a instituciones de educación superior del país: registros del padrón, no personas investigadoras (solo perfiles públicos)",
          label_en:
            "ORCID records affiliated with the country's higher-education institutions: registry records, not researchers (public profiles only)",
          unit: "registros",
          good_direction: "up",
          pillars: ["innovacion-soberania-tecnologica", "educacion", "trabajo-economia"],
          source_key: "ORCID_PUBLIC",
          source_name: "ORCID Public API",
          citation_prefix: "orcid-records-higher-education",
          // The exact query that produced the number — the most specific record
          // this API exposes. There is no per-country page on orcid.org.
          source_url: (iso3) =>
            urlByIso.get(iso3) ?? "https://pub.orcid.org/v3.0/expanded-search/",
        },
        byCountry,
      },
    ];
  },
};

// ════════════════════════════════════════════════════════════════════════════
// 7. WRI_GPPD — clean-firm generation capacity, plant level with coordinates
//    licence CC-BY · redistribute:true · prefix `gppd-` · SourceKey WRI_GPPD
// ════════════════════════════════════════════════════════════════════════════
//
// FRESHNESS (§7.6): v1.3.0 was released 2021-06-02 and WRI has shipped no
// successor. Use it for STRUCTURE, GEOLOCATION and FLEET COMPOSITION only. Every
// label here carries "safra/vintage 2021" and the year of every point is 2021 —
// never the run year.
//
// The ZIP link inside the CKAN package redirects (HTTP 302); `fetch` follows it,
// a bare `curl` without -L does not, and the 1,275-byte redirect body is not a
// ZIP. Asserted on the local ZIP magic bytes.
//
// `country` is already ISO3. Haiti and Belize have NO PLANTS IN THE FILE — that
// is a data-poverty finding, published as their absence, never as 0 MW.

const GPPD_VINTAGE_YEAR = 2021;
const GPPD_ZIP_URL =
  "https://datasets.wri.org/private-admin/dataset/53623dfd-3df6-4f15-a091-67457cdb571f/" +
  "resource/66bcdacc-3d0e-46ad-9271-a5a76b1853d2/download/globalpowerplantdatabasev130.zip";

/** Dispatchable, carbon-free primary fuels — the 24/7 clean-firm siting variable. */
const CLEAN_FIRM_FUELS = new Set(["Hydro", "Geothermal", "Nuclear", "Biomass"]);

export interface GppdPlant {
  iso3: string;
  name: string;
  capacityMw: number;
  lat: number;
  lon: number;
  fuel: string;
  commissioningYear: number | null;
}

let gppdCache: Promise<GppdPlant[]> | null = null;

async function gppdPlants(): Promise<GppdPlant[]> {
  if (gppdCache) return gppdCache;
  gppdCache = (async () => {
    const zipPath = await cachedZip(GPPD_ZIP_URL, "gppd-v130.zip");
    if (!zipPath) return [];
    // The archive holds two PDFs and a README beside the CSV; take the CSV only.
    const { execFileSync } = await import("node:child_process");
    let csvText: string;
    try {
      csvText = execFileSync("unzip", ["-p", zipPath, "global_power_plant_database.csv"], {
        maxBuffer: 256 * 1024 * 1024,
        encoding: "utf8",
      });
    } catch (e) {
      console.warn(`  [gppd] unzip failed: ${(e as Error).message}`);
      return [];
    }
    if (!csvText.startsWith("country,country_long,name,gppd_idnr,capacity_mw")) {
      console.warn("  [gppd] unexpected CSV header — no values published");
      return [];
    }
    const rows = parseCsv(csvText);
    const out: GppdPlant[] = [];
    for (const r of rows) {
      const iso3 = (r.country || "").trim();
      if (!OURS.has(iso3)) continue;
      const mw = Number(r.capacity_mw);
      if (!Number.isFinite(mw)) continue;
      const lat = Number(r.latitude);
      const lon = Number(r.longitude);
      const cy = r.commissioning_year ? Math.round(Number(r.commissioning_year)) : NaN;
      out.push({
        iso3,
        name: (r.name || "").trim(),
        capacityMw: mw,
        lat: Number.isFinite(lat) ? lat : NaN,
        lon: Number.isFinite(lon) ? lon : NaN,
        fuel: (r.primary_fuel || "").trim(),
        commissioningYear: Number.isFinite(cy) && cy > 1850 && cy <= 2021 ? cy : null,
      });
    }
    return out;
  })();
  return gppdCache;
}

const gppdCleanFirmSpec: IndicatorSpec = {
  id: "gppd_clean_firm_capacity_mw",
  snapshot: true, // one observation IS the series (see IndicatorSpec.snapshot)
  label_es:
    "Capacidad limpia y firme instalada: hidro, geotermia, nuclear y biomasa (WRI GPPD, añada 2021)",
  label_en:
    "Installed clean-firm capacity: hydro, geothermal, nuclear, biomass (WRI GPPD, 2021 vintage)",
  unit: "MW",
  good_direction: "up",
  pillars: ["infraestructura", "medio-ambiente-clima"],
  source_key: "WRI_GPPD",
  source_name: "WRI · Global Power Plant Database v1.3.0",
  citation_prefix: "gppd-clean-firm-capacity",
  source_url: (iso3) =>
    `https://datasets.wri.org/datasets/global-power-plant-database?country=${iso3}`,
};

const gppdTotalSpec: IndicatorSpec = {
  id: "gppd_total_capacity_mw",
  snapshot: true, // one observation IS the series (see IndicatorSpec.snapshot)
  label_es: "Capacidad de generación instalada, todas las fuentes (WRI GPPD, añada 2021)",
  label_en: "Installed generation capacity, all fuels (WRI GPPD, 2021 vintage)",
  unit: "MW",
  good_direction: "neutral",
  pillars: ["infraestructura", "medio-ambiente-clima"],
  source_key: "WRI_GPPD",
  source_name: "WRI · Global Power Plant Database v1.3.0",
  citation_prefix: "gppd-total-capacity",
  source_url: gppdCleanFirmSpec.source_url,
};

const gppdCommissionedSpec: IndicatorSpec = {
  id: "gppd_clean_firm_commissioned_cumulative",
  label_es:
    "Capacidad limpia y firme con año de puesta en marcha registrado, acumulada (WRI GPPD, añada 2021)",
  label_en:
    "Clean-firm capacity with a recorded commissioning year, cumulative (WRI GPPD, 2021 vintage)",
  unit: "MW",
  good_direction: "up",
  pillars: ["infraestructura", "medio-ambiente-clima"],
  source_key: "WRI_GPPD",
  source_name: "WRI · Global Power Plant Database v1.3.0",
  citation_prefix: "gppd-clean-firm-commissioned",
  source_url: gppdCleanFirmSpec.source_url,
};

export const adapterWriGppd: Adapter = {
  name: "WRI Global Power Plant Database — clean-firm capacity",
  run: async () => {
    const plants = await gppdPlants();
    if (!plants.length) return [];

    const cleanFirm = new Map<string, number>();
    const total = new Map<string, number>();
    const commissioned = new Map<string, Array<{ year: number; mw: number }>>();
    for (const p of plants) {
      total.set(p.iso3, (total.get(p.iso3) ?? 0) + p.capacityMw);
      if (CLEAN_FIRM_FUELS.has(p.fuel)) {
        cleanFirm.set(p.iso3, (cleanFirm.get(p.iso3) ?? 0) + p.capacityMw);
        if (p.commissioningYear != null) {
          const a = commissioned.get(p.iso3) ?? [];
          a.push({ year: p.commissioningYear, mw: p.capacityMw });
          commissioned.set(p.iso3, a);
        }
      }
    }

    const cfRaw = new Map<string, Array<{ year: number; value: number }>>();
    for (const [iso3, mw] of cleanFirm) {
      cfRaw.set(iso3, [{ year: GPPD_VINTAGE_YEAR, value: Math.round(mw * 10) / 10 }]);
    }
    const totRaw = new Map<string, Array<{ year: number; value: number }>>();
    for (const [iso3, mw] of total) {
      totRaw.set(iso3, [{ year: GPPD_VINTAGE_YEAR, value: Math.round(mw * 10) / 10 }]);
    }
    // Cumulative commissioning curve: only plants that CARRY a commissioning
    // year, so the final value sits below the fleet total by construction. That
    // is stated in the label; nothing is imputed for the plants without a year.
    const comRaw = new Map<string, Array<{ year: number; value: number }>>();
    for (const [iso3, arr] of commissioned) {
      if (arr.length < 2) continue;
      const sorted = arr.sort((a, b) => a.year - b.year);
      const from = Math.floor(sorted[0].year / 10) * 10;
      const pts: Array<{ year: number; value: number }> = [];
      for (let y = from; y <= GPPD_VINTAGE_YEAR; y += 10) {
        const mw = sorted.filter((x) => x.year <= y).reduce((s, x) => s + x.mw, 0);
        pts.push({ year: y, value: Math.round(mw * 10) / 10 });
      }
      const all = sorted.reduce((s, x) => s + x.mw, 0);
      pts.push({ year: GPPD_VINTAGE_YEAR, value: Math.round(all * 10) / 10 });
      comRaw.set(iso3, pts);
    }

    const out: IndicatorData[] = [];
    const com = pack(comRaw);
    if (com.size) out.push({ spec: gppdCommissionedSpec, byCountry: com });
    const cf = pack(cfRaw);
    if (cf.size) out.push({ spec: gppdCleanFirmSpec, byCountry: cf });
    const tot = pack(totRaw);
    if (tot.size) out.push({ spec: gppdTotalSpec, byCountry: tot });
    return out;
  },
};

// ════════════════════════════════════════════════════════════════════════════
// 8. WRI_AQUEDUCT40 — the cooling constraint, at country and ADM1
//    licence CC-BY · redistribute:true · prefix `aqueduct-`
// ════════════════════════════════════════════════════════════════════════════
//
// §7.5, NOT OPTIONAL: quote the INDUSTRIAL weighting for datacenters. Chile's
// headline 4.57 "Extremely High" is the IRRIGATION weighting; the industrial
// weighting — the one that applies to a datacenter — is 3.93, "High (40-80%)".
// Every indicator here filters `weight === "Ind"` and says so in the label.
//
// The country sheet is LONG format: one row per (country x indicator x weight).
// `gid_0` is already ISO3. The -1 / -9999 sentinels are filtered.

const AQUEDUCT_ZIP_URL = "https://aqueduct.wridata.org/Aqueduct40/aqueduct-4-0-country-rankings.zip";
const AQUEDUCT_BASELINE_YEAR = 2023; // the workbook inside the ZIP is dated 2023-08-04

interface AqRow {
  gid_0?: string;
  gid_1?: string;
  name_1?: string;
  indicator_name?: string;
  weight?: string;
  score?: number | string | null;
  cat?: number | string | null;
  year?: number | string | null;
  scenario?: string;
}

function aqScore(r: AqRow): number | null {
  const v = Number(r.score);
  if (!Number.isFinite(v)) return null;
  if (v <= -1) return null; // -1 / -9999 sentinels
  return v;
}

const aqBaselineSpec: IndicatorSpec = {
  id: "aqueduct_water_stress_industrial",
  snapshot: true, // one observation IS the series (see IndicatorSpec.snapshot)
  label_es:
    "Estrés hídrico de base, ponderación INDUSTRIAL: la que aplica a un centro de datos (WRI Aqueduct 4.0)",
  label_en:
    "Baseline water stress, INDUSTRIAL weighting: the one that applies to a datacenter (WRI Aqueduct 4.0)",
  unit: "índice 0–5",
  good_direction: "down",
  pillars: ["medio-ambiente-clima", "infraestructura"],
  source_key: "WRI_AQUEDUCT40",
  source_name: "WRI Aqueduct 4.0",
  citation_prefix: "aqueduct-water-stress-industrial",
  source_url: (iso3) =>
    `https://www.wri.org/applications/aqueduct/country-rankings/?indicator=bws&weight=Ind&country=${iso3}`,
};

const aqFutureSpec: IndicatorSpec = {
  id: "aqueduct_water_stress_industrial_bau",
  label_es:
    "Estrés hídrico PROYECTADO, ponderación industrial, escenario tendencial (WRI Aqueduct 4.0)",
  label_en:
    "PROJECTED water stress, industrial weighting, business-as-usual scenario (WRI Aqueduct 4.0)",
  unit: "índice 0–5",
  good_direction: "down",
  pillars: ["medio-ambiente-clima", "infraestructura"],
  source_key: "WRI_AQUEDUCT40",
  source_name: "WRI Aqueduct 4.0",
  citation_prefix: "aqueduct-water-stress-industrial-bau",
  source_url: (iso3) =>
    `https://www.wri.org/applications/aqueduct/country-rankings/?indicator=bws&weight=Ind&scenario=bau&country=${iso3}`,
};

const aqAdm1Spec: IndicatorSpec = {
  id: "aqueduct_adm1_extreme_water_stress",
  snapshot: true, // one observation IS the series (see IndicatorSpec.snapshot)
  label_es:
    "Unidades subnacionales con estrés hídrico industrial EXTREMO (>80%): dónde no se puede refrigerar",
  label_en:
    "Subnational units at EXTREMELY HIGH industrial water stress (>80%): where cooling is not viable",
  unit: "unidades ADM1",
  good_direction: "down",
  pillars: ["medio-ambiente-clima", "infraestructura"],
  source_key: "WRI_AQUEDUCT40",
  source_name: "WRI Aqueduct 4.0",
  citation_prefix: "aqueduct-adm1-extreme-water-stress",
  source_url: (iso3) =>
    `https://www.wri.org/applications/aqueduct/country-rankings/?indicator=bws&weight=Ind&level=province&country=${iso3}`,
};

export const adapterWriAqueduct: Adapter = {
  name: "WRI Aqueduct 4.0 — water stress at datacenter-siting granularity",
  run: async () => {
    const zipPath = await cachedZip(AQUEDUCT_ZIP_URL, "aqueduct40-country-rankings.zip");
    if (!zipPath) return [];
    // The ZIP holds exactly one XLSX; SheetJS reads a zipped workbook directly
    // only when the ZIP *is* the workbook, so extract first.
    const { execFileSync } = await import("node:child_process");
    const outDir = path.join(CACHE_DIR, "aqueduct40");
    let xlsxPath: string | null = null;
    try {
      execFileSync("unzip", ["-o", "-q", zipPath, "-d", outDir], { maxBuffer: 64 * 1024 * 1024 });
      const stack = [outDir];
      while (stack.length) {
        const d = stack.pop()!;
        for (const e of fs.readdirSync(d, { withFileTypes: true })) {
          const full = path.join(d, e.name);
          if (e.isDirectory()) stack.push(full);
          else if (e.name.endsWith(".xlsx")) xlsxPath = full;
        }
      }
    } catch (e) {
      console.warn(`  [aqueduct] unzip failed: ${(e as Error).message}`);
      return [];
    }
    if (!xlsxPath) {
      console.warn("  [aqueduct] no .xlsx inside the archive — no values published");
      return [];
    }

    // House style (adapters.ts): read the bytes ourselves and hand SheetJS an
    // array — `XLSX.readFile` is not reliable under bun's fs shim.
    const wb = XLSX.read(new Uint8Array(fs.readFileSync(xlsxPath)), { type: "array" });
    const need = ["country_baseline", "country_future", "province_baseline"];
    for (const s of need) {
      if (!wb.SheetNames.includes(s)) {
        console.warn(`  [aqueduct] sheet ${s} missing (have ${wb.SheetNames.join(", ")})`);
        return [];
      }
    }
    const cb = XLSX.utils.sheet_to_json<AqRow>(wb.Sheets["country_baseline"], { defval: null });
    const cf = XLSX.utils.sheet_to_json<AqRow>(wb.Sheets["country_future"], { defval: null });
    const pb = XLSX.utils.sheet_to_json<AqRow>(wb.Sheets["province_baseline"], { defval: null });
    if (!cb.length || !cf.length || !pb.length) {
      console.warn("  [aqueduct] an expected sheet is empty — no values published");
      return [];
    }

    // Baseline, industrial weighting.
    const baseRaw = new Map<string, Array<{ year: number; value: number }>>();
    for (const r of cb) {
      const iso3 = String(r.gid_0 ?? "");
      if (!OURS.has(iso3)) continue;
      if (r.indicator_name !== "bws" || r.weight !== "Ind") continue;
      const v = aqScore(r);
      if (v == null) continue;
      baseRaw.set(iso3, [{ year: AQUEDUCT_BASELINE_YEAR, value: Math.round(v * 1000) / 1000 }]);
    }

    // Projections, industrial weighting, business-as-usual.
    const futRaw = new Map<string, Array<{ year: number; value: number }>>();
    for (const r of cf) {
      const iso3 = String(r.gid_0 ?? "");
      if (!OURS.has(iso3)) continue;
      if (r.indicator_name !== "bws" || r.weight !== "Ind" || r.scenario !== "bau") continue;
      const year = Number(r.year);
      const v = aqScore(r);
      if (!Number.isFinite(year) || v == null) continue;
      const a = futRaw.get(iso3) ?? [];
      a.push({ year, value: Math.round(v * 1000) / 1000 });
      futRaw.set(iso3, a);
    }

    // ADM1 units at category 4 ("Extremely High (>80%)") on the industrial weighting.
    const adm1Total = new Map<string, Set<string>>();
    const adm1Extreme = new Map<string, Set<string>>();
    for (const r of pb) {
      const iso3 = String(r.gid_0 ?? "");
      if (!OURS.has(iso3)) continue;
      if (r.indicator_name !== "bws" || r.weight !== "Ind") continue;
      const gid1 = String(r.gid_1 ?? "");
      if (!gid1) continue;
      const v = aqScore(r);
      if (v == null) continue;
      (adm1Total.get(iso3) ?? adm1Total.set(iso3, new Set()).get(iso3)!).add(gid1);
      if (Number(r.cat) === 4) {
        (adm1Extreme.get(iso3) ?? adm1Extreme.set(iso3, new Set()).get(iso3)!).add(gid1);
      }
    }
    const adm1Raw = new Map<string, Array<{ year: number; value: number }>>();
    for (const [iso3] of adm1Total) {
      adm1Raw.set(iso3, [
        { year: AQUEDUCT_BASELINE_YEAR, value: adm1Extreme.get(iso3)?.size ?? 0 },
      ]);
    }

    const out: IndicatorData[] = [];
    const fut = pack(futRaw);
    if (fut.size) out.push({ spec: aqFutureSpec, byCountry: fut });
    const base = pack(baseRaw);
    if (base.size) out.push({ spec: aqBaselineSpec, byCountry: base });
    const adm1 = pack(adm1Raw);
    if (adm1.size) out.push({ spec: aqAdm1Spec, byCountry: adm1 });
    return out;
  },
};

// ════════════════════════════════════════════════════════════════════════════
// 9. GLOBAL_SOLAR_ATLAS — PV yield and cooling temperature at a real site
//    licence CC BY 4.0 · redistribute:true · prefix `gsa-`
// ════════════════════════════════════════════════════════════════════════════
//
// There is NO country endpoint — this is a POINT API and it must be driven from
// a coordinate. Rather than invent a coordinate table, each country's point is
// taken from WRI_GPPD: the coordinates of its LARGEST CLEAN-FIRM POWER PLANT.
// That is the datacenter-siting question stated literally — what is the solar
// yield and the cooling load where the clean-firm power already is — and it
// keeps every coordinate a fetched value with a named plant behind it.
//
// Consequence, stated rather than hidden: coverage is GPPD's 23 countries.
// Haiti and Belize have no plant in GPPD, so they have no anchor and no value.
//
// Values are Solargis MODELLED long-term averages (PVOUT through 2025, TEMP
// 1994-2025), not measurements. The label says so.

const GSA_YEAR = 2025; // end of the modelled long-term period declared in the payload

interface GsaEnvelope {
  annual?: {
    data?: Record<string, number>;
    metadata?: { layers?: Record<string, { unit?: string; period?: { to?: string } }> };
  };
}

const gsaPvoutSpec: IndicatorSpec = {
  id: "gsa_pvout_clean_firm_site",
  snapshot: true, // one observation IS the series (see IndicatorSpec.snapshot)
  label_es:
    "Rendimiento fotovoltaico específico (modelado) en el sitio de la mayor central limpia y firme del país",
  label_en:
    "Specific photovoltaic yield (modelled) at the site of the country's largest clean-firm plant",
  unit: "kWh/kWp/año",
  good_direction: "up",
  pillars: ["infraestructura", "medio-ambiente-clima"],
  source_key: "GLOBAL_SOLAR_ATLAS",
  source_name: "ESMAP / Banco Mundial · Global Solar Atlas (Solargis)",
  citation_prefix: "gsa-pvout-clean-firm-site",
  source_url: () => "https://globalsolaratlas.info/map",
};

const gsaTempSpec: IndicatorSpec = {
  id: "gsa_air_temp_clean_firm_site",
  snapshot: true, // one observation IS the series (see IndicatorSpec.snapshot)
  label_es:
    "Temperatura media del aire (modelada, 1994-2025) en el sitio de la mayor central limpia y firme: proxy de carga de refrigeración",
  label_en:
    "Mean air temperature (modelled, 1994-2025) at the largest clean-firm plant site: a cooling-load proxy",
  unit: "°C",
  good_direction: "down",
  pillars: ["infraestructura", "medio-ambiente-clima"],
  source_key: "GLOBAL_SOLAR_ATLAS",
  source_name: "ESMAP / Banco Mundial · Global Solar Atlas (Solargis)",
  citation_prefix: "gsa-air-temp-clean-firm-site",
  source_url: () => "https://globalsolaratlas.info/map",
};

export const adapterGlobalSolarAtlas: Adapter = {
  name: "Global Solar Atlas — PV yield & cooling temperature at the clean-firm anchor",
  run: async () => {
    const plants = await gppdPlants();
    if (!plants.length) return [];

    // The anchor: largest clean-firm plant with usable coordinates.
    const anchor = new Map<string, GppdPlant>();
    for (const p of plants) {
      if (!CLEAN_FIRM_FUELS.has(p.fuel)) continue;
      if (!Number.isFinite(p.lat) || !Number.isFinite(p.lon)) continue;
      const cur = anchor.get(p.iso3);
      if (!cur || p.capacityMw > cur.capacityMw) anchor.set(p.iso3, p);
    }

    const pvRaw = new Map<string, Array<{ year: number; value: number }>>();
    const tempRaw = new Map<string, Array<{ year: number; value: number }>>();
    const urlByIso = new Map<string, string>();

    // Undocumented public API behind the web app: one call per point, slowly.
    await mapLimit([...anchor.entries()], 2, async ([iso3, p]) => {
      const loc = `${p.lat.toFixed(4)},${p.lon.toFixed(4)}`;
      const j = await fetchJson<GsaEnvelope>(
        `https://api.globalsolaratlas.info/data/lta?loc=${loc}`,
        { timeoutMs: 45_000 },
      );
      // ── assert the BODY: the layer block AND the two fields we read ──
      const d = j?.annual?.data;
      if (!d || !j?.annual?.metadata?.layers?.PVOUT_csi) return;
      const pv = d.PVOUT_csi;
      const t = d.TEMP;
      if (typeof pv === "number" && Number.isFinite(pv) && pv > 0) {
        pvRaw.set(iso3, [{ year: GSA_YEAR, value: Math.round(pv * 10) / 10 }]);
      }
      if (typeof t === "number" && Number.isFinite(t)) {
        tempRaw.set(iso3, [{ year: GSA_YEAR, value: Math.round(t * 100) / 100 }]);
      }
      urlByIso.set(iso3, `https://globalsolaratlas.info/map?c=${loc},11`);
      await sleep(400);
    });

    const deepLink = (iso3: string) =>
      urlByIso.get(iso3) ?? "https://globalsolaratlas.info/map";

    const out: IndicatorData[] = [];
    const pv = pack(pvRaw);
    if (pv.size) out.push({ spec: { ...gsaPvoutSpec, source_url: deepLink }, byCountry: pv });
    const tp = pack(tempRaw);
    if (tp.size) out.push({ spec: { ...gsaTempSpec, source_url: deepLink }, byCountry: tp });
    return out;
  },
};

// ─── Export ─────────────────────────────────────────────────────────────────

export const RESEARCH_ENERGY_ADAPTERS: Adapter[] = [
  adapterOpenAireFrontier,
  adapterGithubInnovationGraph,
  adapterRor,
  adapterOpenAlexFrontier,
  adapterDoaj,
  adapterOrcid,
  adapterWriGppd,
  adapterWriAqueduct,
  adapterGlobalSolarAtlas,
];
