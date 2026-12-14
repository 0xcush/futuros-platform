/**
 * Frontier-technology sources — QUANTUM lane.
 *
 * Spec: state/FRONTIER_SOURCES_2026-08.md §3.5 (what quantum can and cannot
 * measure), §7.1 (silent-failure traps), §7.4 (country-code schemes), §7.5
 * (framing rules that are not optional).
 * Records: state/frontier-sources.json (7 quantum keys).
 * Prefixes: state/FRONTIER_CITATION_PREFIXES.md (quantum table).
 *
 * THE FINDING THIS LANE EXISTS TO CARRY: research presence, engineering
 * absence. Latin America publishes quantum papers (OpenAIRE resolves all 25
 * countries with a fetched number, six of them a hard zero) and hosts not one
 * named quantum computer in the world's open structured record.
 *
 * Every endpoint below was re-probed with curl on 2026-08-23 before this file
 * was written. Probe results are quoted per adapter.
 *
 * ── The licence gate, applied literally ──────────────────────────────────────
 * Three of the seven quantum records are `redistribute:false` in
 * state/frontier-sources.json and `cite-only`/`share-alike (no-bake)` in
 * src/lib/source-registry.ts. They CANNOT become an `IndicatorData`, because an
 * IndicatorData is baked into parameter-cache by scripts/ingest-multisource.ts:
 *
 *   UNITARY_QOSS_SURVEY   cite-only — no LICENSE file, GitHub API license: None
 *   WIKIPEDIA_QPU_LIST    CC BY-SA — ShareAlike would attach to a derived DB
 *   METRIQ_DATA           CC BY (bakeable) but has NO country field at all,
 *                         so it cannot honestly produce a per-country value
 *
 * They are wired here as exported PROBE functions that return a citation-shaped
 * reference (value + specific deep link + retrieval date) and are deliberately
 * NOT part of `QUANTUM_ADAPTERS`. The integrator may render them as cite-only
 * cards; nothing in this file lets them reach the parameter cache.
 *
 * ── Honesty rules enforced in code, not by comment ───────────────────────────
 *  1. A fetch failure is an ABSENCE. Every network read below asserts the
 *     response BODY (OpenAIRE echoes its own parsed query; OpenAlex echoes the
 *     topic display_name; GitHub's CSV header is asserted verbatim). A null or
 *     malformed body drops that (country, year) — it never becomes a 0.
 *  2. A zero the source actually reports IS a value and is published as one.
 *     That is the headline of this lane, not a rounding artefact.
 *  3. Absence-in-payload is only read as zero where the payload is a COMPLETE
 *     global enumeration and the code proves it is complete (OpenAlex:
 *     `groups_count < per_page`; GitHub: the file carries LATAM rows for other
 *     topics, so the country column works and the gap is the topic's).
 *  4. Nothing is interpolated, estimated, or carried across a year boundary.
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  type Adapter, type IndicatorData, type IndicatorSpec, type SeriesPoint,
  ISO3_COUNTRIES, ISO3_TO_ISO2, ISO2_TO_ISO3,
  fetchJson, fetchText, toSeries, mapLimit, sleep, sha1,
} from "../lib";

const THIS_YEAR = new Date().getFullYear();

/** Polite-pool contact, matching the house OpenAlex adapter. */
const MAILTO = "hola@futuros.xyz";

/**
 * First year of the per-country publication window. Both publication series use
 * the same window so OpenAIRE and OpenAlex stay directly comparable — they are
 * a genuine cross-check (OpenAIRE indexes the ES/PT institutional repositories
 * OpenAlex under-counts), not a duplicate.
 */
const PUB_FIRST_YEAR = 2015;
/**
 * The current year is excluded from publication series: its bucket is
 * year-to-date and would read as a large spurious drop in `delta_pct`.
 * Same rule as `adapterOpenAlex` in scripts/sources/adapters.ts.
 */
const PUB_LAST_YEAR = THIS_YEAR - 1;

const YEARS = (from: number, to: number): number[] =>
  Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i);

/**
 * Portuguese labels. `IndicatorSpec` carries only `label_es` + `label_en`; the
 * platform is trilingual (ES primary), so the PT string lives here keyed by
 * indicator id for the bake overlay to pick up. Keep in sync with the specs.
 */
export const QUANTUM_LABELS_PT: Record<string, string> = {
  openaire_quantum_publications: "Publicações em computação quântica (OpenAIRE)",
  oa_quantum_works: "Trabalhos em computação quântica (OpenAlex)",
  wdquantum_named_quantum_computers: "Computadores quânticos com país anfitrião declarado",
  ghigq_quantum_topic_pushers: "Pessoas que publicam código quântico (acima do limiar do GitHub)",
};

// ─── /tmp cache for the one bulk download in this lane ───────────────────────
//
// GitHub's topics.csv is 1.9 MB and its ingestion cadence is 90 days, so a
// short-lived on-disk cache is polite to the origin and keeps the verification
// harness from re-pulling it on every run. Cache misses are silent; a corrupt
// or unreadable cache falls through to the network. NEVER used for the
// per-country JSON calls, which must be live on every ingest.

const CACHE_DIR = path.join(os.tmpdir(), "futuros-frontier-quantum");
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;

async function fetchTextCached(url: string, timeoutMs: number): Promise<string | null> {
  const file = path.join(CACHE_DIR, `${sha1(url)}.txt`);
  try {
    const st = fs.statSync(file);
    if (Date.now() - st.mtimeMs < CACHE_TTL_MS) return fs.readFileSync(file, "utf8");
  } catch {
    /* cache miss — fall through to the network */
  }
  const text = await fetchText(url, { timeoutMs });
  if (text) {
    try {
      fs.mkdirSync(CACHE_DIR, { recursive: true });
      fs.writeFileSync(file, text);
    } catch {
      /* a read-only tmp is not an ingest failure */
    }
  }
  return text;
}

// ═════════════════════════════════════════════════════════════════════════════
// 1. OPENAIRE_QUANTUM — quantum publications per country per year (all 25)
// ═════════════════════════════════════════════════════════════════════════════
//
// Record: state/frontier-sources.json → OPENAIRE_QUANTUM (ready, share-alike,
// redistribute:true → BAKEABLE with the share-alike obligation travelling on).
//
// Re-probe 2026-08-23 (curl, Accept: application/json):
//   BR all-time                → HTTP 200, 337 B, total 648
//   BR fromDateAccepted 2024   → total 69   BR 2020 → total 39
//   SV all-time                → total 0    (a fetched zero, not a missing row)
// The echoed query on every call was, verbatim:
//   (oaftype exact result) and (resulttypeid exact publication)
//   and ( quantum and computing) and (country exact "BR")
//   and (resultdateofacceptance within "2024-01-01 2024-12-31")
//
// KEYWORD FORM IS LOAD-BEARING (spec §7.1, "keyword matching is FULL-TEXT and
// language-naive"). Three forms were probed for BR:
//   quantum+computing        → 648   ← chosen; reproduces the spec's probe
//   "quantum+computing"      → 619   (quoting changes the parse, not the phrase)
//   computación+cuántica     → 0     the API mis-decodes UTF-8 in `keywords`
//   computação+quântica      → 0     (the echo shows "computaciÃ³n and cuÃ¡ntica")
// So the ES/PT keyword cross-check the record's notes suggest is NOT available
// on this endpoint: it is an encoding failure, not a finding about the corpus.
// Documented here rather than silently dropped.
//
// SILENT-FAILURE GUARD: the endpoint returns HTTP 200 with a well-formed
// envelope for a query it did not apply. `assertOpenaireEcho` re-reads the
// echoed query string and refuses any response that does not carry BOTH the
// country clause and the date window. A refusal drops the point; it never zeroes.

const OPENAIRE_KEYWORDS = "quantum+computing";

/** Exported for the contract test: the echoed query must carry our filters. */
export function assertOpenaireEcho(echo: string, iso2: string, year: number): boolean {
  return (
    echo.includes(`(country exact "${iso2}")`) &&
    echo.includes(`"${year}-01-01 ${year}-12-31"`) &&
    echo.includes("quantum") &&
    echo.includes("computing")
  );
}

interface OpenaireEnvelope {
  response?: {
    header?: {
      query?: { $?: string };
      total?: { $?: number | string };
    };
  };
}

async function openaireCount(iso2: string, year: number): Promise<number | null> {
  const url =
    `https://api.openaire.eu/search/publications?keywords=${OPENAIRE_KEYWORDS}` +
    `&country=${iso2}` +
    `&fromDateAccepted=${year}-01-01&toDateAccepted=${year}-12-31` +
    `&size=0&format=json`;
  const json = await fetchJson<OpenaireEnvelope>(url, { retries: 2, timeoutMs: 45_000 });
  const header = json?.response?.header;
  const echo = header?.query?.$;
  if (typeof echo !== "string" || !assertOpenaireEcho(echo, iso2, year)) return null;
  const total = Number(header?.total?.$);
  if (!Number.isFinite(total) || total < 0) return null;
  return total;
}

const OPENAIRE_QUANTUM_SPEC: Omit<IndicatorSpec, "source_url"> = {
  id: "openaire_quantum_publications",
  label_es: "Publicaciones en computación cuántica (OpenAIRE)",
  label_en: "Quantum-computing publications (OpenAIRE)",
  unit: "public./año",
  good_direction: "up",
  pillars: ["innovacion-soberania-tecnologica", "educacion"],
  source_key: "OPENAIRE_QUANTUM",
  source_name: "OpenAIRE Graph · corte de computación cuántica",
  citation_prefix: "openaire-quantum-publications",
};

export const adapterOpenAireQuantum: Adapter = {
  name: "OpenAIRE — quantum publications per country/year",
  run: async () => {
    const tasks: Array<{ iso3: string; iso2: string; year: number }> = [];
    for (const iso3 of ISO3_COUNTRIES) {
      const iso2 = ISO3_TO_ISO2[iso3];
      if (!iso2) continue;
      for (const year of YEARS(PUB_FIRST_YEAR, PUB_LAST_YEAR)) tasks.push({ iso3, iso2, year });
    }

    const raw = new Map<string, Array<{ year: number; value: number | null }>>();
    let fetched = 0;
    let refused = 0;
    // Gentle: 3 in flight, a short pause per call. ~275 calls of ~340 B each.
    await mapLimit(tasks, 3, async (t) => {
      const n = await openaireCount(t.iso2, t.year);
      await sleep(120);
      if (n == null) {
        refused++;
        return; // absence, never a zero
      }
      fetched++;
      const arr = raw.get(t.iso3) ?? [];
      arr.push({ year: t.year, value: n });
      raw.set(t.iso3, arr);
    });
    if (refused) console.warn(`  [openaire-quantum] ${refused} call(s) dropped (no valid echo)`);
    if (fetched === 0) return [];

    const byCountry = new Map<string, SeriesPoint[]>();
    for (const [iso3, pts] of raw) {
      const s = toSeries(pts);
      if (s.length >= 2) byCountry.set(iso3, s);
    }
    // The whole point of this source is that it resolves ALL 25. If a run comes
    // back with a small fraction of them, the endpoint moved (the legacy
    // /search API is being migrated to graph.openaire.eu/api/v1) — refuse
    // rather than ship a partial that reads as regional collapse.
    if (byCountry.size < 20) {
      console.warn(`  [openaire-quantum] only ${byCountry.size}/25 countries — refusing`);
      return [];
    }
    return [{
      spec: {
        ...OPENAIRE_QUANTUM_SPEC,
        source_url: (iso3) =>
          "https://explore.openaire.eu/search/find/research-outcomes" +
          `?f0=q&fv0=quantum%20computing&country=%22${ISO3_TO_ISO2[iso3] ?? ""}%22`,
      },
      byCountry,
    }];
  },
};

// ═════════════════════════════════════════════════════════════════════════════
// 2. OPENALEX_QUANTUM_WORKS — quantum works per country per year
// ═════════════════════════════════════════════════════════════════════════════
//
// Record: OPENALEX_QUANTUM_WORKS (ready, CC0, redistribute:true → BAKEABLE).
//
// Re-probe 2026-08-23:
//   /topics/T10682 → "Quantum Computing Algorithms and Architecture", 126,347 works
//   works?filter=primary_topic.id:T10682,publication_year:2024&group_by=
//     authorships.countries → HTTP 200, meta.count 8171, groups_count 109,
//     per_page 200; US 1436, CN 863, IN 595, DE 465 …
//
// TWO TRAPS FROM §7.1, both guarded below:
//   (a) "a wrong topic id resolves to a real but wrong topic and returns
//        plausible counts. Assert display_name every cycle." → assertTopic().
//   (b) group_by omits zero-count groups. Absence is only read as a real zero
//        when `groups_count < per_page`, i.e. the enumeration is complete. If
//        OpenAlex ever paginates the grouping, absent countries are dropped
//        instead of zeroed.
// `primary_topic.id` (conservative) is fixed forever: `topics.id` returns
// roughly double and switching mid-series silently breaks the trend.
// `authorships.countries` counts a paper once per country, so country counts
// sum to more than `meta.count` — never derive a share by division here.
// group_by keys are FULL URLs (§7.4): split on "/" for the ISO2.

const OPENALEX_QUANTUM_TOPIC = "T10682";
const OPENALEX_TOPIC_NAME = "Quantum Computing Algorithms and Architecture";
const OPENALEX_PER_PAGE = 200;

/** Exported for the contract test: refuse a topic id that resolved elsewhere. */
export function assertTopic(displayName: string | undefined | null): boolean {
  return (displayName ?? "").trim().toLowerCase() === OPENALEX_TOPIC_NAME.toLowerCase();
}

interface OpenAlexGroupBy {
  meta?: { count?: number; groups_count?: number; per_page?: number };
  group_by?: Array<{ key?: string; key_display_name?: string; count?: number }>;
}

const OPENALEX_QUANTUM_SPEC: Omit<IndicatorSpec, "source_url"> = {
  id: "oa_quantum_works",
  label_es: "Trabajos en computación cuántica (OpenAlex)",
  label_en: "Quantum-computing works (OpenAlex)",
  unit: "trab./año",
  good_direction: "up",
  pillars: ["innovacion-soberania-tecnologica", "educacion"],
  source_key: "OPENALEX_QUANTUM_WORKS",
  source_name: "OpenAlex · corte temático de computación cuántica",
  citation_prefix: "oa-quantum-works",
};

export const adapterOpenAlexQuantum: Adapter = {
  name: "OpenAlex — quantum works per country/year",
  run: async () => {
    const topic = await fetchJson<{ id?: string; display_name?: string }>(
      `https://api.openalex.org/topics/${OPENALEX_QUANTUM_TOPIC}?mailto=${MAILTO}`,
      { timeoutMs: 30_000 },
    );
    if (!assertTopic(topic?.display_name)) {
      console.warn(
        `  [oa-quantum] ${OPENALEX_QUANTUM_TOPIC} resolved to ` +
        `"${topic?.display_name ?? "(no response)"}" — refusing to ingest`,
      );
      return [];
    }

    const raw = new Map<string, Array<{ year: number; value: number | null }>>();
    const years = YEARS(PUB_FIRST_YEAR, PUB_LAST_YEAR);
    await mapLimit(years, 3, async (year) => {
      const url =
        `https://api.openalex.org/works?filter=primary_topic.id:${OPENALEX_QUANTUM_TOPIC},` +
        `publication_year:${year}&group_by=authorships.countries` +
        `&per_page=${OPENALEX_PER_PAGE}&mailto=${MAILTO}`;
      const json = await fetchJson<OpenAlexGroupBy>(url, { timeoutMs: 45_000 });
      await sleep(120);
      const groups = json?.group_by;
      if (!Array.isArray(groups) || groups.length === 0) return; // absence
      const groupsCount = Number(json?.meta?.groups_count);
      const perPage = Number(json?.meta?.per_page ?? OPENALEX_PER_PAGE);
      // Only a provably complete enumeration lets an absent country mean zero.
      const complete = Number.isFinite(groupsCount) && groupsCount < perPage;
      if (!complete) {
        console.warn(`  [oa-quantum] ${year}: groups_count ${groupsCount} >= per_page ${perPage} — zeros suppressed`);
      }

      const byIso3 = new Map<string, number>();
      for (const g of groups) {
        const key = g.key ?? "";
        const iso2 = key.split("/").pop()?.toUpperCase() ?? "";
        const iso3 = ISO2_TO_ISO3[iso2];
        const count = Number(g.count);
        if (!iso3 || !Number.isFinite(count)) continue;
        byIso3.set(iso3, count);
      }
      for (const iso3 of ISO3_COUNTRIES) {
        const present = byIso3.get(iso3);
        if (present === undefined && !complete) continue; // cannot prove a zero
        const arr = raw.get(iso3) ?? [];
        arr.push({ year, value: present ?? 0 });
        raw.set(iso3, arr);
      }
    });

    const byCountry = new Map<string, SeriesPoint[]>();
    for (const [iso3, pts] of raw) {
      const s = toSeries(pts);
      if (s.length >= 2) byCountry.set(iso3, s);
    }
    if (byCountry.size < 20) {
      console.warn(`  [oa-quantum] only ${byCountry.size}/25 countries — refusing`);
      return [];
    }
    return [{
      spec: {
        ...OPENALEX_QUANTUM_SPEC,
        // Same filter as the fetch AND as OPENALEX_QUANTUM_WORKS url_template
        // (primary_topic.id + country + publication_year). Must stay byte-equal
        // to deepLinkFor(citation_id) so ingest / bake / chat agree.
        source_url: (iso3, year) =>
          `https://openalex.org/works?filter=primary_topic.id:${OPENALEX_QUANTUM_TOPIC},` +
          `authorships.countries:${ISO3_TO_ISO2[iso3] ?? ""}` +
          (year ? `,publication_year:${year}` : ""),
      },
      byCountry,
    }];
  },
};

// ═════════════════════════════════════════════════════════════════════════════
// 3. WIKIDATA_QUANTUM_HARDWARE — installed quantum computers per country
// ═════════════════════════════════════════════════════════════════════════════
//
// Record: WIKIDATA_QUANTUM_HARDWARE (ready, CC0, redistribute:true → BAKEABLE).
//
// Re-probe 2026-08-23 (WDQS, descriptive UA, format=json): HTTP 200, 3,380 B,
// exactly 9 bindings — byte-identical in size to the spec's probe:
//   IBM Q System One (USA) · Zuchongzhi (CHN) · National Quantum Computing
//   Centre (GBR) · Helmi (FIN) · AQuRA (DEU, 2022-09-01) · Zu Chongzhi No 3
//   (CHN, 2025-01-01) · Sycamore processor, Sycamore, IBM Q System Two (no P17)
// Zero LATAM. A broader query adding Q113565667 and P276 returned the same 9,
// so the roster is not an artefact of the class chosen.
//
// COUNTRY CODES WITHOUT A HARDCODED MAP: the query binds `?country wdt:P298
// ?iso3`, so ISO3 comes out of Wikidata itself (USA/CHN/GBR/FIN/DEU on this
// run). Nothing in this adapter maps a country NAME to a code.
//
// FRAMING (record notes, mandatory): Wikidata's hardware coverage is THIN —
// three of the nine machines carry no P17 at all — so "no country" is NOT "no
// machine". The indicator is named for exactly what it counts: named machines
// with a DECLARED host country in the open structured record.
//
// THE SERIES IS COMPUTED, NOT BACKDATED. Each yearly point is
// `count(machines with this ISO3 AND inception year <= Y)`, evaluated on the
// fetched rows. Machines without a P571 inception are excluded from the
// cumulative, so for a hosting country the series is a FLOOR. For our 25 the
// matching set is empty at every year, so every point is a real zero derived
// from the payload — not one zero copied backwards.

const WIKIDATA_SPARQL = `SELECT ?item ?itemLabel ?countryLabel ?iso3 ?inception WHERE {
  ?item wdt:P31/wdt:P279* wd:Q176555 .
  OPTIONAL { ?item wdt:P17 ?country . OPTIONAL { ?country wdt:P298 ?iso3 . } }
  OPTIONAL { ?item wdt:P571 ?inception . }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en,es". }
}`;

/**
 * Per-country re-runnable proof query — the citation deep link.
 *
 * TRIPLE ORDER IS LOAD-BEARING. The obvious form binds the country first
 * (`?country wdt:P298 "BRA" . ?item wdt:P17 ?country`) and WDQS then walks
 * every item in Brazil before applying the class: it returned HTTP 504
 * "upstream request timeout" on 2026-08-23. Matching the tiny quantum-computer
 * class FIRST and filtering the ISO3 afterwards runs instantly.
 *
 * PROVEN NON-DEGENERATE (the §7.1 empty-bindings trap: a wrong triple shape
 * returns 200 with an empty result that is indistinguishable from a real zero).
 * Same query, three ISO3 values, 2026-08-23:
 *   USA → 200, 1 binding  (IBM Q System One)
 *   CHN → 200, 2 bindings (Zuchongzhi, Zu Chongzhi № 3)
 *   BRA → 200, 0 bindings ← a real zero, from a query that demonstrably returns
 *                            rows when rows exist
 */
function wikidataCountryQuery(iso3: string): string {
  return `SELECT ?item ?itemLabel ?countryLabel ?inception WHERE {
  ?item wdt:P31/wdt:P279* wd:Q176555 .
  ?item wdt:P17 ?country .
  ?country wdt:P298 ?iso3 .
  FILTER(?iso3 = "${iso3}")
  OPTIONAL { ?item wdt:P571 ?inception . }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "es,en". }
}`;
}

export interface QuantumMachine {
  label: string;
  iso3: string | null;
  country: string | null;
  inceptionYear: number | null;
}

interface SparqlBindings {
  results?: { bindings?: Array<Record<string, { value?: string }>> };
}

/** Exported for the harness/report: the world roster behind the regional zero. */
export async function fetchWikidataQuantumMachines(): Promise<QuantumMachine[] | null> {
  const url =
    "https://query.wikidata.org/sparql?format=json&query=" +
    encodeURIComponent(WIKIDATA_SPARQL);
  const json = await fetchJson<SparqlBindings>(url, { timeoutMs: 90_000 });
  const rows = json?.results?.bindings;
  // A structurally empty result means the query or the class broke — a broken
  // query and a world with no quantum computers are indistinguishable from the
  // body alone, so an empty binding set is refused, never published as zeros.
  if (!Array.isArray(rows) || rows.length === 0) return null;
  return rows.map((r) => {
    const inc = r.inception?.value ?? "";
    const y = parseInt(inc.slice(0, 4), 10);
    return {
      label: r.itemLabel?.value ?? "(unnamed)",
      iso3: r.iso3?.value ?? null,
      country: r.countryLabel?.value ?? null,
      inceptionYear: Number.isFinite(y) ? y : null,
    };
  });
}

const WD_FIRST_YEAR = 2015;

const WIKIDATA_QUANTUM_SPEC: Omit<IndicatorSpec, "source_url"> = {
  id: "wdquantum_named_quantum_computers",
  label_es: "Computadoras cuánticas con nombre y país anfitrión declarado",
  label_en: "Named quantum computers with a declared host country",
  unit: "máquinas",
  good_direction: "up",
  pillars: ["innovacion-soberania-tecnologica", "infraestructura"],
  source_key: "WIKIDATA_QUANTUM_HARDWARE",
  source_name: "Wikidata · registro abierto de computadoras cuánticas",
  citation_prefix: "wdquantum-named-machines",
};

export const adapterWikidataQuantumHardware: Adapter = {
  name: "Wikidata — named quantum computers per host country",
  run: async () => {
    const machines = await fetchWikidataQuantumMachines();
    if (!machines) {
      console.warn("  [wdquantum] empty/failed SPARQL result — refusing (absence, not zero)");
      return [];
    }
    const withCountry = machines.filter((m) => m.iso3);
    console.warn(
      `  [wdquantum] ${machines.length} named machines worldwide, ` +
      `${withCountry.length} with a declared host country: ` +
      `${[...new Set(withCountry.map((m) => m.iso3))].sort().join(", ")}`,
    );

    const years = YEARS(WD_FIRST_YEAR, THIS_YEAR);
    const byCountry = new Map<string, SeriesPoint[]>();
    for (const iso3 of ISO3_COUNTRIES) {
      const ours = withCountry.filter((m) => m.iso3 === iso3);
      if (ours.length) {
        // Would be genuine news. Only dated machines can enter a cumulative
        // series; anything undated is reported, never silently folded in.
        console.warn(
          `  [wdquantum] ${iso3} hosts ${ours.length} named machine(s): ` +
          ours.map((m) => `${m.label} (${m.inceptionYear ?? "no inception date"})`).join("; "),
        );
      }
      const pts = years.map((year) => ({
        year,
        value: ours.filter((m) => m.inceptionYear !== null && m.inceptionYear <= year).length,
      }));
      byCountry.set(iso3, toSeries(pts));
    }
    return [{
      spec: {
        ...WIKIDATA_QUANTUM_SPEC,
        // A WDQS permalink that re-runs the per-country proof in the browser.
        source_url: (iso3) =>
          "https://query.wikidata.org/#" + encodeURIComponent(wikidataCountryQuery(iso3)),
      },
      byCountry,
    }];
  },
};

// ═════════════════════════════════════════════════════════════════════════════
// 4. GITHUB_INNOVATION_GRAPH_QUANTUM — quantum-software practice per economy
// ═════════════════════════════════════════════════════════════════════════════
//
// Record: GITHUB_INNOVATION_GRAPH_QUANTUM (ready, CC0, redistribute:true →
// BAKEABLE). Distinct slice from GITHUB_INNOVATION_GRAPH (developers.csv):
// different file, same repo and licence.
//
// Re-probe 2026-08-23: data/topics.csv → HTTP 200, 1,892,445 B (byte-identical
// to the spec's probe). Header verbatim: num_pushers,topic,iso2_code,year,quarter
//   topic="quantum-computing" → 25 rows: 24 US + 1 IN (2026Q1)
//   topic="quantum"           →  7 rows: 7 US (2024Q3 → 2026Q1)
//   = the spec's 32 `grep quantum` rows, which counted BOTH topics.
//   US trajectory: 116 pushers 2020Q2 → 316 in 2026Q1.
//   LATAM ISO2 among quantum rows: NONE.
// The same file carries 5,337 rows for 21 of our 25 economies on other topics
// (BR 3,817, AR 439, CO 281, MX 273 …), so the country column works and the gap
// belongs to the TOPIC, not the geography. That is asserted in code below.
//
// FRAMING IS MANDATORY (spec §7.5 and the registry methodology): topics are
// reported only above a privacy/volume threshold. The label therefore says
// "por encima del umbral de reporte" and NEVER "cero desarrolladores".
//
// ANNUALISATION: GitHub's unit is pushers per QUARTER. Summing four quarters
// would double-count a developer active all year, so the annual value is the
// MAX quarterly value — a floor on distinct developers. Only years with all
// four quarters present in the file are emitted, so a partial current year
// cannot read as a collapse.

const GITHUB_TOPICS_CSV =
  "https://raw.githubusercontent.com/github/innovationgraph/main/data/topics.csv";
const GITHUB_TOPICS_HEADER = "num_pushers,topic,iso2_code,year,quarter";
/** Both topics GitHub publishes for this field; the spec's count covers both. */
const QUANTUM_TOPICS = new Set(["quantum-computing", "quantum"]);

export interface TopicRow {
  pushers: number;
  topic: string;
  iso2: string;
  year: number;
  quarter: number;
}

/** Exported for the contract test. Refuses a file whose header changed. */
export function parseTopicsCsv(text: string): TopicRow[] | null {
  const lines = text.split("\n");
  if ((lines[0] ?? "").trim() !== GITHUB_TOPICS_HEADER) return null;
  const out: TopicRow[] = [];
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    const parts = line.split(",");
    if (parts.length !== 5) continue;
    const pushers = Number(parts[0]);
    const year = Number(parts[3]);
    const quarter = Number(parts[4]);
    if (!Number.isFinite(pushers) || !Number.isFinite(year) || !Number.isFinite(quarter)) continue;
    out.push({ pushers, topic: parts[1], iso2: parts[2], year, quarter });
  }
  return out;
}

const GITHUB_QUANTUM_SPEC: Omit<IndicatorSpec, "source_url"> = {
  id: "ghigq_quantum_topic_pushers",
  label_es: "Personas que publican código cuántico (por encima del umbral de reporte de GitHub)",
  label_en: "People pushing quantum code (above GitHub's reporting threshold)",
  unit: "pers./trim. (máx.)",
  good_direction: "up",
  pillars: ["innovacion-soberania-tecnologica", "trabajo-economia", "educacion"],
  source_key: "GITHUB_INNOVATION_GRAPH_QUANTUM",
  source_name: "GitHub Innovation Graph · tema de computación cuántica",
  citation_prefix: "ghigq-quantum-pushers",
};

export const adapterGitHubQuantumTopic: Adapter = {
  name: "GitHub Innovation Graph — quantum topic pushers per economy",
  run: async () => {
    const text = await fetchTextCached(GITHUB_TOPICS_CSV, 180_000);
    if (!text) {
      console.warn("  [ghigq] topics.csv unreachable — absence, not zero");
      return [];
    }
    const rows = parseTopicsCsv(text);
    if (!rows?.length) {
      console.warn("  [ghigq] topics.csv header changed or body empty — refusing");
      return [];
    }

    // GUARD A: the quantum topic must exist somewhere in the file. If it does
    // not, GitHub retired the topic and "no LATAM rows" would mean nothing.
    const quantumRows = rows.filter((r) => QUANTUM_TOPICS.has(r.topic));
    if (!quantumRows.length) {
      console.warn("  [ghigq] no quantum topic rows at all — refusing (topic may be retired)");
      return [];
    }
    // GUARD B: our economies must appear in the file on OTHER topics, or the
    // country column — not the topic — is what is missing.
    const oursIso2 = new Set(
      (ISO3_COUNTRIES as readonly string[]).map((i) => ISO3_TO_ISO2[i]).filter(Boolean),
    );
    const oursAnyTopic = new Set(rows.filter((r) => oursIso2.has(r.iso2)).map((r) => r.iso2));
    if (oursAnyTopic.size < 15) {
      console.warn(
        `  [ghigq] only ${oursAnyTopic.size} of our economies appear on any topic — refusing`,
      );
      return [];
    }
    console.warn(
      `  [ghigq] ${quantumRows.length} quantum rows worldwide across ` +
      `${new Set(quantumRows.map((r) => r.iso2)).size} economies ` +
      `(${[...new Set(quantumRows.map((r) => r.iso2))].sort().join(", ")}); ` +
      `${oursAnyTopic.size}/25 of ours present on other topics`,
    );

    // Years for which the file holds all four quarters (globally).
    const quartersByYear = new Map<number, Set<number>>();
    for (const r of rows) {
      const s = quartersByYear.get(r.year) ?? new Set<number>();
      s.add(r.quarter);
      quartersByYear.set(r.year, s);
    }
    const completeYears = [...quartersByYear.entries()]
      .filter(([, qs]) => qs.size === 4)
      .map(([y]) => y)
      .sort((a, b) => a - b);
    if (completeYears.length < 2) {
      console.warn("  [ghigq] fewer than 2 complete years in the file — refusing");
      return [];
    }

    // iso2 → year → max quarterly pushers on a quantum topic.
    const maxByIso2Year = new Map<string, Map<number, number>>();
    for (const r of quantumRows) {
      const m = maxByIso2Year.get(r.iso2) ?? new Map<number, number>();
      m.set(r.year, Math.max(m.get(r.year) ?? 0, r.pushers));
      maxByIso2Year.set(r.iso2, m);
    }

    const byCountry = new Map<string, SeriesPoint[]>();
    for (const iso3 of ISO3_COUNTRIES) {
      const iso2 = ISO3_TO_ISO2[iso3];
      if (!iso2) continue;
      const m = maxByIso2Year.get(iso2);
      const pts = completeYears.map((year) => ({ year, value: m?.get(year) ?? 0 }));
      byCountry.set(iso3, toSeries(pts));
    }
    return [{
      spec: {
        ...GITHUB_QUANTUM_SPEC,
        // Per-economy Innovation Graph page; all 25 verified HTTP 200 on
        // 2026-08-23 (including BZ, GY, HT, SR, which carry no topic rows).
        source_url: (iso3) =>
          `https://innovationgraph.github.com/economies/${ISO3_TO_ISO2[iso3] ?? ""}`,
      },
      byCountry,
    }];
  },
};

// ═════════════════════════════════════════════════════════════════════════════
// CITE-ONLY / NO-GEO PROBES — deliberately NOT in QUANTUM_ADAPTERS
// ═════════════════════════════════════════════════════════════════════════════

/**
 * UNITARY_QOSS_SURVEY — quantum software practitioners per country.
 *
 * `redistribute:false` (no LICENSE file; the GitHub API reports license: None).
 * This is the ONLY open dataset that measures quantum PEOPLE rather than
 * papers, and it names all 25 countries explicitly, so a zero is a RECORDED
 * zero and not a missing row — which is exactly why it hurts that it cannot be
 * baked. It returns a citation-shaped reference only.
 *
 * Re-probe 2026-08-23: HTTP 200, 26,714 B, 867 lines; the "Q10. In what country
 * do you currently live?" block starts at line 103 and holds 197 country rows,
 * ending at ",Answered,1117".
 *
 * PARSING: the CSV is NOT tabular — it is a stacked question-block export, so a
 * naive DictReader yields one garbage column. The Q10 block is located by its
 * question text and read until the next blank line or ",Answered" row.
 * TTO's label is "Trinidad & Tobago" with an ampersand (a real mapping trap).
 * Per-country n is tiny and self-selected: Costa Rica's "1" is ONE PERSON.
 */
export const QOSS_SURVEY_CSV =
  "https://raw.githubusercontent.com/unitaryfoundation/qoss-survey/main/2025/" +
  "2025_Quantum_Open_Source_Software_Survey.csv";
export const QOSS_SURVEY_DEEP_LINK = "https://unitaryfoundation.github.io/survey-2025/";

/** Survey country label → ISO3, for our 25 only. Labels verified verbatim. */
const QOSS_NAME_TO_ISO3: Record<string, string> = {
  "Argentina": "ARG", "Belize": "BLZ", "Bolivia": "BOL", "Brazil": "BRA",
  "Chile": "CHL", "Colombia": "COL", "Costa Rica": "CRI", "Cuba": "CUB",
  "Dominican Republic": "DOM", "Ecuador": "ECU", "El Salvador": "SLV",
  "Guatemala": "GTM", "Guyana": "GUY", "Haiti": "HTI", "Honduras": "HND",
  "Jamaica": "JAM", "Mexico": "MEX", "Nicaragua": "NIC", "Panama": "PAN",
  "Paraguay": "PRY", "Peru": "PER", "Suriname": "SUR",
  "Trinidad & Tobago": "TTO", "Uruguay": "URY", "Venezuela": "VEN",
};

export interface QossReference {
  /** iso3 → respondents living in that country (a RECORDED zero is a value). */
  byCountry: Record<string, number>;
  latamTotal: number;
  worldAnswered: number | null;
  url: string;
  retrieved_at: string;
  license: "cite-only";
}

/** Exported for the contract test: parse the stacked Q10 block. */
export function parseQossCountryBlock(csv: string): Map<string, number> | null {
  const lines = csv.split("\n").map((l) => l.replace(/\r$/, ""));
  const start = lines.findIndex((l) => l.startsWith("Q10.") && /country/i.test(l));
  if (start < 0) return null;
  if (!(lines[start + 1] ?? "").startsWith("Answer Choices")) return null;
  const out = new Map<string, number>();
  for (let i = start + 2; i < lines.length; i++) {
    const l = lines[i];
    if (!l.trim() || l.startsWith(",Answered") || /^Q\d+\./.test(l)) break;
    const parts = l.split(",");
    if (parts.length < 3) continue;
    const n = Number(parts[parts.length - 1]);
    const name = parts.slice(0, parts.length - 2).join(",").trim();
    if (!Number.isFinite(n) || !name) continue;
    out.set(name, n);
  }
  return out.size ? out : null;
}

export async function probeQossPractitioners(): Promise<QossReference | null> {
  const csv = await fetchText(QOSS_SURVEY_CSV, { timeoutMs: 60_000 });
  if (!csv) return null;
  const table = parseQossCountryBlock(csv);
  if (!table) {
    console.warn("  [qoss] Q10 country block not found — refusing");
    return null;
  }
  const byCountry: Record<string, number> = {};
  for (const [name, iso3] of Object.entries(QOSS_NAME_TO_ISO3)) {
    const v = table.get(name);
    if (v === undefined) continue; // absent from the survey ≠ zero respondents
    byCountry[iso3] = v;
  }
  const answeredLine = csv
    .split("\n")
    .slice(csv.split("\n").findIndex((l) => l.startsWith("Q10.")))
    .find((l) => l.startsWith(",Answered"));
  const worldAnswered = answeredLine ? Number(answeredLine.split(",").pop()) : null;
  return {
    byCountry,
    latamTotal: Object.values(byCountry).reduce((a, b) => a + b, 0),
    worldAnswered: Number.isFinite(worldAnswered as number) ? (worldAnswered as number) : null,
    url: QOSS_SURVEY_DEEP_LINK,
    retrieved_at: new Date().toISOString(),
    license: "cite-only",
  };
}

/**
 * WIKIPEDIA_QPU_LIST — the independent second witness to the regional zero.
 *
 * CC BY-SA: ShareAlike would attach to any derived database, so under house
 * policy this is cite-only. It is a tertiary source and is cited as such, with
 * the retrieval date: its job is to corroborate Wikidata, not to found a claim.
 * The article also warns some devices were "only announced at press conferences
 * with no actual demonstrations" — never present these as verified specs.
 *
 * Re-probe 2026-08-23: HTTP 200, 46,383 B; wikitext 45,100 chars, 112 row
 * separators. Literal substring counts across the whole article: Brazil 0,
 * Mexico 0, Chile 0, Argentina 0, Colombia 0, Peru 0, Uruguay 0, Cuba 0,
 * Costa Rica 0, Venezuela 0, Panama 0, "Latin" 0.
 */
export const WIKIPEDIA_QPU_ENDPOINT =
  "https://en.wikipedia.org/w/api.php?action=parse&page=List_of_quantum_processors" +
  "&prop=wikitext&format=json&formatversion=2";
export const WIKIPEDIA_QPU_DEEP_LINK =
  "https://en.wikipedia.org/wiki/List_of_quantum_processors";

const LATAM_ARTICLE_NAMES = [
  "Argentina", "Belize", "Bolivia", "Brazil", "Chile", "Colombia", "Costa Rica",
  "Cuba", "Dominican Republic", "Ecuador", "El Salvador", "Guatemala", "Guyana",
  "Haiti", "Honduras", "Jamaica", "Mexico", "Nicaragua", "Panama", "Paraguay",
  "Peru", "Suriname", "Trinidad", "Uruguay", "Venezuela", "Latin America",
];

export interface QpuListReference {
  deviceRows: number;
  latamMentions: Record<string, number>;
  latamMentionTotal: number;
  url: string;
  retrieved_at: string;
  license: "cite-only";
}

export async function probeWikipediaQpuList(): Promise<QpuListReference | null> {
  const json = await fetchJson<{ parse?: { wikitext?: string } }>(
    WIKIPEDIA_QPU_ENDPOINT,
    { timeoutMs: 60_000 },
  );
  const wt = json?.parse?.wikitext;
  if (typeof wt !== "string" || wt.length < 5_000) return null;
  const latamMentions: Record<string, number> = {};
  for (const name of LATAM_ARTICLE_NAMES) {
    latamMentions[name] = wt.split(name).length - 1;
  }
  return {
    deviceRows: wt.split("|-").length - 1,
    latamMentions,
    latamMentionTotal: Object.values(latamMentions).reduce((a, b) => a + b, 0),
    url: WIKIPEDIA_QPU_DEEP_LINK,
    retrieved_at: new Date().toISOString(),
    license: "cite-only",
  };
}

/**
 * METRIQ_DATA — the frontier a regional programme would have to match.
 *
 * CC BY 4.0 and therefore bakeable in principle, but the payload has NO country
 * field: the string "country" appears nowhere in any result file. It cannot
 * honestly produce a per-country value, so it produces none. It is wired as a
 * global frontier reference: how many named devices are under continuous
 * benchmark, from which providers, at which versions.
 *
 * Re-probe 2026-08-23: the git trees API returns the whole repository in ONE
 * call (408 entries, truncated:false) instead of walking the 60 req/h contents
 * API. 325 blobs under metriq-gym/, 40 distinct version/provider/device dirs,
 * versions v0.3 → v0.7, providers aws / braket / ibm / origin / quantinuum /
 * local. Devices: ibm_boston, ibm_fez, ibm_kingston, ibm_marrakesh,
 * ibm_miami, ibm_pittsburgh, ibm_torino, iqm_emerald, iqm_garnet,
 * rigetti_cepheus-1-108q, ionq_forte-1, wukong_72, wk_c102-2, wk_c180, h2-2.
 * The only geography anywhere in the payload is the AWS Braket region embedded
 * in a device ARN (eu-north-1, us-east-1, us-west-1) — none in Latin America.
 */
export const METRIQ_TREE_ENDPOINT =
  "https://api.github.com/repos/unitaryfoundation/metriq-data/git/trees/main?recursive=1";
export const METRIQ_DEEP_LINK =
  "https://github.com/unitaryfoundation/metriq-data/tree/main/metriq-gym";

export interface MetriqReference {
  versions: string[];
  providers: string[];
  devices: string[];
  /** AWS Braket regions appearing in device ARNs — the only geo in the payload. */
  brakerRegions: string[];
  url: string;
  retrieved_at: string;
  license: "cc-by";
  /** Why this source produces no per-country indicator. */
  no_country_field: true;
}

export async function probeMetriqFrontier(): Promise<MetriqReference | null> {
  const json = await fetchJson<{ truncated?: boolean; tree?: Array<{ path?: string; type?: string }> }>(
    METRIQ_TREE_ENDPOINT,
    { timeoutMs: 60_000 },
  );
  const tree = json?.tree;
  if (!Array.isArray(tree) || tree.length === 0) return null;
  if (json?.truncated) console.warn("  [metriq] tree truncated — counts are a floor");
  const versions = new Set<string>();
  const providers = new Set<string>();
  const devices = new Set<string>();
  const regions = new Set<string>();
  for (const n of tree) {
    const p = n.path ?? "";
    if (!p.startsWith("metriq-gym/")) continue;
    const parts = p.split("/");
    if (parts[1]) versions.add(parts[1]);
    if (parts[2]) providers.add(parts[2]);
    if (parts[3] && parts[3] !== "results.json") devices.add(parts[3]);
    const m = /_((?:us|eu|ap|sa|ca|me|af)-[a-z]+-\d)_/.exec(p);
    if (m) regions.add(m[1]);
  }
  if (!devices.size) return null;
  return {
    versions: [...versions].sort(),
    providers: [...providers].sort(),
    devices: [...devices].sort(),
    brakerRegions: [...regions].sort(),
    url: METRIQ_DEEP_LINK,
    retrieved_at: new Date().toISOString(),
    license: "cc-by",
    no_country_field: true,
  };
}

// ═════════════════════════════════════════════════════════════════════════════

/**
 * The four bakeable quantum adapters. METRIQ_DATA, WIKIPEDIA_QPU_LIST and
 * UNITARY_QOSS_SURVEY are intentionally absent — see the licence gate at the
 * top of this file. Adding any of them here would bake a cite-only source.
 */
export const QUANTUM_ADAPTERS: Adapter[] = [
  adapterOpenAireQuantum,
  adapterOpenAlexQuantum,
  adapterWikidataQuantumHardware,
  adapterGitHubQuantumTopic,
];

/** Every `IndicatorData` this lane can emit, for the integrator's manifest. */
export const QUANTUM_INDICATOR_IDS = [
  "openaire_quantum_publications",
  "oa_quantum_works",
  "wdquantum_named_quantum_computers",
  "ghigq_quantum_topic_pushers",
] as const;

export type QuantumIndicatorId = (typeof QUANTUM_INDICATOR_IDS)[number];

/** Unused-import guard for the type-only re-export surface. */
export type { IndicatorData as QuantumIndicatorData };
