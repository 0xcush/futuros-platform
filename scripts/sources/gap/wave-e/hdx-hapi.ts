/**
 * Humanitarian context — OCHA HDX HAPI v2 (hapi.humdata.org).
 *
 * HAPI is OCHA's Humanitarian API: one normalized, keyless REST surface over the
 * datasets the Centre for Humanitarian Data curates on HDX (ACLED conflict
 * events, OCHA FTS appeal funding, the OPHI/UNDP global MPI, IPC food security,
 * IOM DTM displacement, WFP prices, INFORM risk, UNHCR stocks). Futuros already
 * ingests several of those upstream publishers directly, so this adapter exists
 * only for the slices no wired source carries: **who gets targeted in political
 * violence, how often people take to the streets, how much humanitarian money a
 * country is asked for and actually receives, and the internationally
 * comparable multidimensional-poverty series**.
 *
 * Access (keyless, verified live 2026-08-18):
 *   https://hapi.humdata.org/api/v2/<category>/<subcategory>?location_code=<ISO3>&limit=…&offset=…&app_identifier=<b64>
 *   `app_identifier` is NOT a key, a token or a registration: it is
 *   base64("<app name>:<contact e-mail>"), generated locally (HAPI even exposes
 *   /api/v2/encode_app_identifier to build it for you). Omit it → HTTP 403
 *   {"error":"Invalid app identifier"}; send any well-formed one → 200. It has
 *   no rate-limit tier attached and nothing is registered anywhere, so this
 *   stays inside the keyless rule. `limit` maxes out at 10,000 (20,000 → 422),
 *   paging is `offset`.
 *
 * WHAT WAS MEASURED BEFORE ANYTHING WAS BUILT (per-country sweep of
 * /api/v2/metadata/data-availability, 2026-08-18) — HAPI's LAC coverage is very
 * uneven and most of it is below the 8-country floor:
 *   conflict-events 25/25 · national-risk 25/25 · baseline-population 25/25 ·
 *   refugees 25/25 · funding 22/25 · rainfall 22/25 · poverty-rate 21/25 ·
 *   returnees 17/25 · food-prices 15/25 · **idps 7/25 · humanitarian-needs 6/25
 *   (COL GTM HND HTI SLV VEN) · food-security/IPC 6/25 (DOM ECU GTM HND HTI SLV)
 *   · operational-presence 3/25**. The last four are below the floor and are not
 *   built at all — including the IPC food-security series this module was
 *   originally scoped around. See the console.warn in `run()`.
 *
 * Deliberate omissions (they would duplicate a fact the corpus already has):
 *   - `national-risk` — this IS the INFORM Risk Index, already wired.
 *   - `baseline-population` — WB SP.POP.TOTL / UN WPP, already wired twice.
 *   - `refugees-persons-of-concern` and `returnees` — UNHCR is already wired
 *     (`unhcr_abroad`, `unhcr_hosted`) from UNHCR's own API.
 *   - ACLED `political_violence` events and fatalities — the same concept as the
 *     wired `ucdp_organized_violence_events` / `ucdp_organized_violence_deaths`.
 *     Only the two ACLED cuts UCDP does NOT publish separately are shipped:
 *     `civilian_targeting` (who the victims are) and `demonstration` (protest and
 *     riot activity, which UCDP does not code at all). ACLED's three event-type
 *     buckets are explicitly NON-mutually-exclusive (civilian targeting is a
 *     subset of political violence), so they are never summed here.
 *   - `food-prices-market-monitor` — 15/25, but the rows are per-commodity,
 *     per-market local-currency prices; turning them into a national food-price
 *     index would be Futuros inventing a statistic, not ingesting one.
 *   - `rainfall` — 22/25 but dekadal per-admin1; an unweighted mean of admin1
 *     dekads is not a defensible national rainfall anomaly.
 *
 * Shape gotchas, all found the hard way against the live API:
 *   - **COL, HTI and VEN have NO admin0 conflict rows.** Every other geo returns
 *     exactly 312 national rows (3 event types × 104 months, zero-event months
 *     included). Those three are published ONLY at admin2 — `admin_level=1`
 *     returns 0 rows for them — so their national totals here are SUMS over
 *     HAPI's admin2 rows (COL ≈ 210k rows, VEN ≈ 105k, HTI ≈ 13k, ~60 s total).
 *     Any event HAPI could not map to an admin2 unit is therefore missing from
 *     those three national totals; the methodology text says so.
 *   - Conflict rows are MONTHLY. A calendar year is only emitted when all 12
 *     months are present, which is what cuts the in-progress current year (the
 *     API today carries 2018-01 … 2026-08) without hard-coding a year.
 *   - Funding rows carry `appeal_code:"Not specified"` with `requirements_usd:
 *     null` — that is FTS funding recorded outside any appeal. Those rows are
 *     dropped: only named appeals have a requirement to divide by. FTS also
 *     books multi-year contributions FORWARD (BRA has rows starting 2027 and
 *     2028), so the series is cut at the last complete calendar year.
 *   - Poverty rows are the OPHI/UNDP global MPI: `mpi` is a 0-1 fraction while
 *     every other column is a percentage (the API docs flag this). Reference
 *     periods are survey rounds, not years, and only 14/25 countries have two or
 *     more of them at admin0 — CHL, PAN, URY and VEN have none at all.
 *   - Citations: HAPI's own resources are global files (one `resource_hdx_id`
 *     shared by every country), so they cannot carry a per-country citation.
 *     HDX does publish a per-country HAPI dataset — `data.humdata.org/dataset/
 *     hdx-hapi-<iso3>`, listing `hdx_hapi_conflict_event_<iso3>.csv`,
 *     `…_funding_<iso3>.csv`, `…_poverty_rate_<iso3>.csv` — which is the exact
 *     artifact behind these numbers. Verified 200 for 20 of our 25; it 404s for
 *     CHL, GUY, PAN, TTO and URY, which fall back to that country's HDX group
 *     page (verified 200, country-specific title and payload for all five).
 *
 * Licence: HAPI itself is free to use; the licence travels with each upstream
 * dataset (HDX records them as "Other"). ACLED's terms are attribution +
 * non-commercial, the strictest leg in this module, so the source record is
 * registered `non-commercial`.
 */
import {
  ISO3_COUNTRIES, type Adapter, type IndicatorData, type IndicatorSpec, type SeriesPoint,
  sleep, toSeries,
} from "../../lib";

const API = "https://hapi.humdata.org/api/v2";

/**
 * base64("<app>:<contact>") — self-generated, not a credential. See header.
 * The contact is the repository maintainer, the same address git already
 * records on every commit here.
 */
const APP_IDENTIFIER = Buffer.from("futuros-ingest:hola@futuros.xyz").toString("base64");

/** HAPI rejects limit>10000 with HTTP 422. */
const PAGE = 10_000;

/** Guard so a pathological country can never spin forever. COL needs ~22 pages. */
const MAX_PAGES = 60;

/** HDX publishes a per-country HAPI dataset for these 20 (verified 200). */
const HAS_HAPI_DATASET_PAGE = new Set([
  "ARG", "BLZ", "BOL", "BRA", "COL", "CRI", "CUB", "DOM", "ECU", "GTM",
  "HND", "HTI", "JAM", "MEX", "NIC", "PER", "PRY", "SLV", "SUR", "VEN",
]);

/** CHL, GUY, PAN, TTO, URY 404 on the dataset page → their HDX country page. */
function hdxUrl(iso3: string): string {
  const slug = iso3.toLowerCase();
  return HAS_HAPI_DATASET_PAGE.has(iso3)
    ? `https://data.humdata.org/dataset/hdx-hapi-${slug}`
    : `https://data.humdata.org/group/${slug}`;
}

/**
 * HAPI rate-limits hard and sends NO Retry-After / X-RateLimit headers: a first
 * pass that ran the three sections with Promise.all lost 4 of 22 conflict geos
 * and 4 of 14 poverty geos to bare HTTP 429s. So every request goes through this
 * one serialized fetcher: a fixed gap between calls, and an exponential,
 * generous backoff on 429 specifically. The sections are also run sequentially
 * rather than in parallel for the same reason.
 */
const REQUEST_GAP_MS = 350;

async function hapiFetch<T>(url: string): Promise<T | null> {
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { Accept: "application/json", "User-Agent": "FuturosIngest/1.0" },
        signal: AbortSignal.timeout(90_000),
      });
      if (res.status === 429) {
        await sleep(2_000 * 2 ** attempt);
        continue;
      }
      if (!res.ok) {
        if (attempt >= 2) {
          console.warn(`  [hapi] ${res.status} ${url.slice(0, 100)}`);
          return null;
        }
        await sleep(1_000 * (attempt + 1));
        continue;
      }
      return (await res.json()) as T;
    } catch (e) {
      if (attempt >= 3) {
        console.warn(`  [hapi] failed ${url.slice(0, 100)}: ${(e as Error).message}`);
        return null;
      }
      await sleep(1_000 * (attempt + 1));
    }
  }
  console.warn(`  [hapi] gave up after repeated 429s: ${url.slice(0, 100)}`);
  return null;
}

async function hapiPaged<T>(
  path: string,
  params: Record<string, string>,
): Promise<T[] | null> {
  const rows: T[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const qs = new URLSearchParams({
      ...params,
      limit: String(PAGE),
      offset: String(page * PAGE),
      app_identifier: APP_IDENTIFIER,
    });
    const body = await hapiFetch<{ data: T[] }>(`${API}/${path}?${qs}`);
    await sleep(REQUEST_GAP_MS);
    if (!body || !Array.isArray(body.data)) return rows.length ? rows : null;
    rows.push(...body.data);
    if (body.data.length < PAGE) return rows;
  }
  console.warn(`  [hapi] ${path} ${params.location_code}: hit the ${MAX_PAGES}-page guard`);
  return rows;
}

/** "2024-03-01T00:00:00" → 2024. */
function year(iso: string): number {
  return Number(iso.slice(0, 4));
}

/** "2024-03-01T00:00:00" → "03". */
function month(iso: string): string {
  return iso.slice(5, 7);
}

function spec(o: Omit<IndicatorSpec, "source_key" | "source_name" | "source_url">): IndicatorSpec {
  return {
    ...o,
    source_key: "HDX_HAPI",
    source_name: "OCHA · HDX HAPI",
    source_url: hdxUrl,
  };
}

/** Emit only countries with ≥2 points; warn and drop anything under the floor. */
function pack(s: IndicatorSpec, byCountry: Map<string, SeriesPoint[]>): IndicatorData[] {
  const kept = new Map<string, SeriesPoint[]>();
  for (const [iso3, series] of byCountry) if (series.length >= 2) kept.set(iso3, series);
  if (kept.size < 8) {
    console.warn(`  [hapi] ${s.id}: only ${kept.size} countries — below the floor, dropped`);
    return [];
  }
  return [{ spec: s, byCountry: kept }];
}

// ─── 1. ACLED conflict events ───────────────────────────────────────────────

interface ConflictRow {
  location_code: string;
  admin_level: number;
  event_type: "civilian_targeting" | "demonstration" | "political_violence";
  events: number | null;
  fatalities: number | null;
  reference_period_start: string;
}

/** No admin0 rows exist for these; their national totals are admin2 sums. */
const CONFLICT_SUBNATIONAL_ONLY = new Set(["COL", "HTI", "VEN"]);

interface ConflictPick {
  id: string;
  eventType: ConflictRow["event_type"];
  field: "events" | "fatalities";
  label_es: string;
  label_en: string;
  unit: string;
  good_direction: IndicatorSpec["good_direction"];
  pillars: string[];
  citation_prefix: string;
}

const CONFLICT_PICKS: ConflictPick[] = [
  {
    id: "hapi_acled_demonstration_events", eventType: "demonstration", field: "events",
    label_es: "Manifestaciones y disturbios registrados (eventos ACLED)",
    label_en: "Demonstration events recorded (ACLED: protests and riots)",
    unit: "eventos por año", good_direction: "neutral",
    pillars: ["gobernanza-democratica", "cohesion-social-inclusion"],
    citation_prefix: "hdxhapi-acled-demo",
  },
  {
    id: "hapi_acled_civilian_targeting_events", eventType: "civilian_targeting", field: "events",
    label_es: "Eventos de violencia dirigida contra civiles (ACLED)",
    label_en: "Civilian-targeting events (ACLED)",
    unit: "eventos por año", good_direction: "down", pillars: ["seguridad"],
    citation_prefix: "hdxhapi-acled-civev",
  },
  {
    id: "hapi_acled_civilian_targeting_fatalities", eventType: "civilian_targeting",
    field: "fatalities",
    label_es: "Muertes en eventos de violencia dirigida contra civiles (ACLED)",
    label_en: "Fatalities in civilian-targeting events (ACLED)",
    unit: "personas fallecidas por año", good_direction: "down",
    pillars: ["seguridad"], citation_prefix: "hdxhapi-acled-civfat",
  },
];

async function runConflict(): Promise<IndicatorData[]> {
  // eventType → iso3 → year → { total, months }
  const acc = new Map<string, Map<string, Map<number, { total: number; months: Set<string> }>>>();
  for (const pick of CONFLICT_PICKS) acc.set(pick.id, new Map());

  for (const iso3 of ISO3_COUNTRIES) {
    const subnational = CONFLICT_SUBNATIONAL_ONLY.has(iso3);
    const rows = await hapiPaged<ConflictRow>("coordination-context/conflict-events", {
      location_code: iso3,
      ...(subnational ? {} : { admin_level: "0" }),
    });
    if (!rows?.length) {
      console.warn(`  [hapi] conflict-events: no rows for ${iso3}`);
      continue;
    }
    // For the three subnational-only geos every row is admin2; keep the level we
    // expect so a future admin0 backfill can never be double-counted with them.
    const wanted = rows.filter((r) => r.admin_level === (subnational ? 2 : 0));
    for (const pick of CONFLICT_PICKS) {
      const byCountry = acc.get(pick.id)!;
      const byYear = byCountry.get(iso3) ?? new Map();
      byCountry.set(iso3, byYear);
      for (const r of wanted) {
        if (r.event_type !== pick.eventType) continue;
        const v = r[pick.field];
        if (v == null) continue;
        const y = year(r.reference_period_start);
        const cell = byYear.get(y) ?? { total: 0, months: new Set<string>() };
        cell.total += v;
        cell.months.add(month(r.reference_period_start));
        byYear.set(y, cell);
      }
    }
  }

  const out: IndicatorData[] = [];
  for (const pick of CONFLICT_PICKS) {
    const byCountry = new Map<string, SeriesPoint[]>();
    for (const [iso3, byYear] of acc.get(pick.id)!) {
      // Only complete calendar years: this is what excludes the in-progress
      // current year without hard-coding it.
      const points = [...byYear.entries()]
        .filter(([, cell]) => cell.months.size === 12)
        .map(([y, cell]) => ({ year: y, value: cell.total }));
      byCountry.set(iso3, toSeries(points));
    }
    out.push(
      ...pack(
        spec({
          id: pick.id, label_es: pick.label_es, label_en: pick.label_en, unit: pick.unit,
          good_direction: pick.good_direction, pillars: pick.pillars,
          citation_prefix: pick.citation_prefix,
        }),
        byCountry,
      ),
    );
  }
  return out;
}

// ─── 2. OCHA FTS appeal funding ─────────────────────────────────────────────

interface FundingRow {
  location_code: string;
  appeal_code: string;
  requirements_usd: number | null;
  funding_usd: number;
  reference_period_start: string;
}

async function runFunding(): Promise<IndicatorData[]> {
  // FTS books multi-year contributions into future years; only completed
  // calendar years are observations.
  const lastComplete = new Date().getUTCFullYear() - 1;
  const reqByCountry = new Map<string, SeriesPoint[]>();
  const covByCountry = new Map<string, SeriesPoint[]>();

  for (const iso3 of ISO3_COUNTRIES) {
    const rows = await hapiPaged<FundingRow>("coordination-context/funding", {
      location_code: iso3,
    });
    if (!rows?.length) {
      console.warn(`  [hapi] funding: no rows for ${iso3}`);
      continue;
    }
    const byYear = new Map<number, { req: number; fund: number }>();
    for (const r of rows) {
      // "Not specified" = funding recorded outside any appeal, with no
      // requirement to divide by.
      if (r.appeal_code === "Not specified") continue;
      if (r.requirements_usd == null || r.requirements_usd <= 0) continue;
      const y = year(r.reference_period_start);
      if (!Number.isFinite(y) || y > lastComplete) continue;
      const cell = byYear.get(y) ?? { req: 0, fund: 0 };
      cell.req += r.requirements_usd;
      cell.fund += r.funding_usd ?? 0;
      byYear.set(y, cell);
    }
    reqByCountry.set(
      iso3,
      toSeries([...byYear.entries()].map(([y, c]) => ({ year: y, value: c.req / 1e6 }))),
    );
    covByCountry.set(
      iso3,
      toSeries(
        [...byYear.entries()].map(([y, c]) => ({ year: y, value: (c.fund / c.req) * 100 })),
      ),
    );
  }

  return [
    ...pack(
      spec({
        id: "hapi_fts_appeal_requirements_usd",
        label_es: "Requerimientos de los llamamientos humanitarios (OCHA FTS)",
        label_en: "Humanitarian appeal requirements (OCHA FTS)",
        unit: "millones de US$ por año", good_direction: "neutral",
        pillars: ["cohesion-social-inclusion"], citation_prefix: "hdxhapi-fts-req",
      }),
      reqByCountry,
    ),
    ...pack(
      spec({
        id: "hapi_fts_appeal_funding_coverage",
        label_es: "Cobertura financiera de los llamamientos humanitarios (OCHA FTS)",
        label_en: "Funding coverage of humanitarian appeals (OCHA FTS)",
        unit: "% de los requerimientos financiados", good_direction: "up",
        pillars: ["cohesion-social-inclusion"], citation_prefix: "hdxhapi-fts-cov",
      }),
      covByCountry,
    ),
  ];
}

// ─── 3. OPHI / UNDP global MPI ──────────────────────────────────────────────

interface PovertyRow {
  location_code: string;
  admin_level: number;
  mpi: number | null;
  headcount_ratio: number | null;
  intensity_of_deprivation: number | null;
  vulnerable_to_poverty: number | null;
  in_severe_poverty: number | null;
  reference_period_start: string;
}

interface PovertyPick {
  id: string;
  field: keyof Pick<
    PovertyRow,
    "headcount_ratio" | "intensity_of_deprivation" | "vulnerable_to_poverty" | "in_severe_poverty"
  >;
  label_es: string;
  /** Verbatim from the HAPI OpenAPI field description. */
  label_en: string;
  unit: string;
  citation_prefix: string;
}

const POVERTY_PICKS: PovertyPick[] = [
  {
    id: "hapi_ophi_mpi_headcount_ratio", field: "headcount_ratio",
    label_es: "Incidencia de la pobreza multidimensional (IPM global): personas privadas en 33% o más de los indicadores",
    label_en: "Multidimensional poverty headcount ratio: the percentage of people deprived in 33% or more indicators",
    unit: "% de la población", citation_prefix: "hdxhapi-mpi-h",
  },
  {
    id: "hapi_ophi_mpi_intensity", field: "intensity_of_deprivation",
    label_es: "Intensidad de la privación en el IPM global: proporción media de indicadores en que los pobres están privados",
    label_en: "Intensity of deprivation: the average proportion of indicators in which people are deprived",
    unit: "% de los indicadores", citation_prefix: "hdxhapi-mpi-a",
  },
  {
    id: "hapi_ophi_mpi_severe_poverty", field: "in_severe_poverty",
    label_es: "Pobreza multidimensional severa: personas privadas en 50% o más de los indicadores",
    label_en: "In severe poverty: the percentage of people deprived in 50% or more indicators",
    unit: "% de la población", citation_prefix: "hdxhapi-mpi-sev",
  },
  {
    id: "hapi_ophi_mpi_vulnerable", field: "vulnerable_to_poverty",
    label_es: "Población vulnerable a la pobreza multidimensional: privada en 20-33% de los indicadores",
    label_en: "Vulnerable to poverty: the percentage of people deprived in 20-33% of indicators",
    unit: "% de la población", citation_prefix: "hdxhapi-mpi-vul",
  },
];

async function runPoverty(): Promise<IndicatorData[]> {
  const acc = new Map<string, Map<string, SeriesPoint[]>>();
  for (const p of POVERTY_PICKS) acc.set(p.id, new Map());

  for (const iso3 of ISO3_COUNTRIES) {
    const rows = await hapiPaged<PovertyRow>("food-security-nutrition-poverty/poverty-rate", {
      location_code: iso3,
      admin_level: "0",
    });
    if (!rows?.length) continue;
    for (const p of POVERTY_PICKS) {
      const points: SeriesPoint[] = [];
      for (const r of rows) {
        const v = r[p.field];
        if (v == null) continue;
        // Reference periods are survey rounds; the start year is the label OPHI
        // itself uses for the round.
        points.push({ year: year(r.reference_period_start), value: v });
      }
      if (points.length) acc.get(p.id)!.set(iso3, toSeries(points));
    }
  }

  const out: IndicatorData[] = [];
  for (const p of POVERTY_PICKS) {
    out.push(
      ...pack(
        spec({
          id: p.id, label_es: p.label_es, label_en: p.label_en, unit: p.unit,
          good_direction: "down", pillars: ["cohesion-social-inclusion"],
          citation_prefix: p.citation_prefix,
        }),
        acc.get(p.id)!,
      ),
    );
  }
  return out;
}

export const hdxHapiAdapter: Adapter = {
  name: "hdx-hapi",
  async run(): Promise<IndicatorData[]> {
    try {
      console.warn(
        "  [hapi] not built (measured below the 8-country floor in LAC): " +
          "food-security/IPC 6/25, humanitarian-needs 6/25, idps 7/25, " +
          "operational-presence 3/25",
      );
      // Sequential on purpose — see the note on hapiFetch: HAPI 429s under
      // concurrency and silently costs coverage.
      const conflict = await runConflict();
      const funding = await runFunding();
      const poverty = await runPoverty();
      return [...conflict, ...funding, ...poverty];
    } catch (e) {
      console.warn(`  [hapi] adapter failed: ${(e as Error).message}`);
      return [];
    }
  },
};
