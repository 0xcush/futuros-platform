/**
 * Humanitarian funding — OCHA Financial Tracking Service (FTS).
 *
 * Futuros already carries *development* finance (World Bank / IFC / MIGA / GCF
 * project pipelines, OECD revenue statistics, IMF WEO) but nothing at all about
 * **humanitarian** money: the emergency flows that appear when a hurricane, a
 * displacement crisis or a state collapse outruns a country's own fiscal
 * capacity. FTS is the UN's registry of exactly those flows — every reported
 * contribution from a donor to a recipient, self-reported by donors and
 * implementing agencies and curated by OCHA — and it is the only global source
 * that is both keyless and complete enough to cover all 25 Futuros geographies.
 *
 * ── Access (keyless, verified live 2026-08-18) ──────────────────────────────
 *   GET https://api.hpc.tools/v1/public/fts/flow?countryISO3=<ISO3>&year=<YYYY>
 *     → 200 JSON, no key, no cookie, no Accept header required. Body is
 *       { status, data: { incoming, outgoing, internal, flows[] }, meta }.
 *   GET https://api.hpc.tools/v2/public/plan?year=<YYYY>          (appeals)
 *   GET https://api.hpc.tools/v1/public/fts/flow?planId=<ID>      (appeal funding)
 *   GET https://api.worldbank.org/v2/.../SP.POP.TOTL              (denominator)
 *
 * ── What we sum, and why it is NOT double-counted ──────────────────────────
 * The obvious trap here is `data.flows[]`: it is paginated (200 per page, with
 * `meta.nextLink`) and a single contribution can appear under a country *and*
 * under an appeal, and a multi-year contribution appears under every usage year
 * it spans. Summing `flows[].amountUSD` yourself is how you get a number that is
 * both too big and wrong (many flow objects carry `amountUSD: -1` with the real
 * figure in `fullParkedAmountUSD`, and parent/child flows overlap via
 * `parentFlowId`/`childFlowIds`).
 *
 * So this adapter **never touches `flows[]`**. It reads the pre-computed
 * aggregates FTS returns alongside them:
 *   - `data.incoming.fundingTotal`  → money whose destination location is this
 *     country, for this usage year. Paid + committed, **pledges excluded**.
 *   - `data.incoming.pledgeTotal`   → pledges only (not summed into the above).
 *   - `data.incoming.flowCount`     → number of distinct incoming flows.
 *   - `data.outgoing.fundingTotal`  → money whose *source* location is this
 *     country: the donor side.
 * These aggregates are computed over the whole result set, not the returned
 * page (HTI 2023: `flows.length` 200, `meta.count` 362, `incoming.flowCount`
 * 360 + `outgoing.flowCount` 2), so `&limit=1` is passed to shrink each
 * response from ~370 KB to ~3 KB without changing a single total. 650
 * country-year requests then cost ~35 s and ~2 MB.
 *
 * The aggregates also handle the shared-boundary problem for us: a flow whose
 * destination carries four `UsageYear` objects with `behavior: "shared"` (a
 * 2020-2023 multi-year grant) is NOT credited in full to each year. Verified:
 * FTS's own country page for Colombia 2023 prints 439,560,662, which is exactly
 * `incoming.fundingTotal` from the year-filtered call. The cheaper
 * `&groupby=year` call (one request per country, all years at once) was tested
 * as an alternative and matches for 5 of 6 spot checks but differs for COL 2023
 * (439,501,726 vs 439,560,662 — it folds shared-boundary amounts differently),
 * so the year-filtered call is used: it is the number the publisher displays.
 *
 * ── Shape gotchas measured on the real API ─────────────────────────────────
 *   - Rate limiting is real: 8 concurrent requests produced ~150 HTTP 429s out
 *     of 675; 3 concurrent produced zero. Hence `CONCURRENCY = 3` plus a
 *     429-aware backoff (lib's `fetchJson` retries too fast and too few times
 *     for this host).
 *   - A country-year with no reported flow returns `fundingTotal: 0`, HTTP 200
 *     — not an error and not a missing key. Zero is emitted as *absent*, never
 *     as an observation: FTS records reported flows, so 0 means "nothing was
 *     reported to FTS", which is not the same claim as "no humanitarian money
 *     arrived". (Jamaica 2023 returning 0 in the earlier probe is this case.)
 *   - `countryISO3` is honoured for all 25 geos; no name matching needed.
 *   - The human-readable country page is `fts.unocha.org/countries/<numeric
 *     location id>/summary/<year>`; the id is FTS's own, NOT ISO or M49, and is
 *     mandatory — `/countries/<id>/flows` and `/countries/<id>/summary` both
 *     404, and an invalid id 404s (checked: id 9999). The 25 ids below come from
 *     `https://api.hpc.tools/v1/public/location` and every one was verified to
 *     return 200 with its own country name in `<title>`.
 *
 * ── Years ──────────────────────────────────────────────────────────────────
 * Series run 2000-2025. 2026 exists and is non-zero for 22 of 25 geos, but FTS
 * usage-year 2026 is dominated by forward commitments booked in 2025 against a
 * year that is one-third elapsed — a projection, not an observation — so it is
 * cut. Early years are genuinely thin (2000: 5 geos; 2006 onward: 19-25).
 *
 * ── What was dropped, and why ──────────────────────────────────────────────
 *   - **Pledges** (`incoming.pledgeTotal`). 20 geos clear two observations, but
 *     the median country has 3 non-zero years across 27 and the 2020 COVID
 *     spike (17 geos) dominates; a pledge is also an intention, not money.
 *   - **`flows[]`-derived splits** (by donor, by sector, by organization type).
 *     They need the paginated flow list and the parent/child de-duplication
 *     described above; out of scope for a 5-minute adapter.
 *   - **Multi-country appeal requirements.** The Regional Refugee and Migrant
 *     Response Plan (RMRP) alone lists 17 Futuros geos, and `revisedRequirements`
 *     is plan-level with no per-country split, so attributing it per country
 *     would be inventing numbers. Only plans whose *single* admin-0 location is
 *     a Futuros country are used for the coverage indicator below.
 *
 * Licence: OCHA FTS data is public and free to reuse with attribution (the FTS
 * site states data may be used freely with credit to FTS/OCHA); no key, no
 * account, no click-through. Recorded as `cc-by`.
 */
import {
  ISO3_COUNTRIES, type Adapter, type IndicatorData, type IndicatorSpec, type SeriesPoint,
  mapLimit, sleep, toSeries,
} from "../../lib";

const FTS_API = "https://api.hpc.tools/v1/public";
const PLAN_API = "https://api.hpc.tools/v2/public";

/** FTS starts being usable for LATAM around 2000; 2026 is forward-booked. */
const MIN_YEAR = 2000;
const MAX_YEAR = 2025;

/** 8 concurrent requests → ~150/675 HTTP 429. 3 → zero. Do not raise this. */
const CONCURRENCY = 3;

/**
 * FTS numeric location ids, from `GET /v1/public/location` (adminLevel 0), each
 * verified to render its own country page. These are FTS's internal ids — not
 * ISO numeric, not M49 (Haiti is 96, Honduras 99, Colombia 49).
 */
const FTS_LOCATION_ID: Record<string, number> = {
  ARG: 11, BLZ: 23, BOL: 27, BRA: 32, CHL: 45, COL: 49, CRI: 54, CUB: 57,
  DOM: 64, ECU: 65, GTM: 91, GUY: 95, HND: 99, HTI: 96, JAM: 111, MEX: 144,
  NIC: 161, PAN: 172, PER: 175, PRY: 174, SLV: 67, SUR: 213, TTO: 227,
  URY: 239, VEN: 242,
};

/**
 * Per-country deep link to the publisher's own page. `source_url` only receives
 * an iso3 (the contract has no year), so it points at the country summary for
 * the last year of the series; that page's year selector reaches every cited
 * year, and its printed "Total reported funding" is the number ingested here.
 */
function countryUrl(iso3: string): string {
  const id = FTS_LOCATION_ID[iso3] ?? FTS_LOCATION_ID.HTI;
  return `https://fts.unocha.org/countries/${id}/summary/${MAX_YEAR}`;
}

/**
 * 429-aware JSON GET. lib's `fetchJson` gives up after 3 tries with 400/800 ms
 * gaps, which is not enough headroom for api.hpc.tools under any concurrency;
 * this backs off a full second per attempt and treats 429 as retryable rather
 * than fatal. Returns null (never throws) so a partial outage degrades coverage
 * instead of failing the ingest.
 */
async function getJson<T = any>(url: string): Promise<T | null> {
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { Accept: "application/json", "User-Agent": "FuturosIngest/1.0" },
        signal: AbortSignal.timeout(45_000),
      });
      if (res.status === 429) {
        await sleep(1_000 * (attempt + 1));
        continue;
      }
      if (!res.ok) {
        if (attempt === 4) {
          console.warn(`  [fts] ${res.status} ${url.slice(0, 100)}`);
          return null;
        }
        await sleep(600 * (attempt + 1));
        continue;
      }
      return (await res.json()) as T;
    } catch (e) {
      if (attempt === 4) {
        console.warn(`  [fts] failed ${url.slice(0, 100)}: ${(e as Error).message}`);
        return null;
      }
      await sleep(600 * (attempt + 1));
    }
  }
  return null;
}

interface FlowAggregate {
  flowCount: number;
  fundingTotal: number;
  pledgeTotal: number;
}
interface FlowResponse {
  status: string;
  data: { incoming: FlowAggregate; outgoing: FlowAggregate };
}

function spec(o: Omit<IndicatorSpec, "source_key" | "source_name" | "source_url">): IndicatorSpec {
  return {
    ...o,
    source_key: "OCHA_FTS",
    source_name: "OCHA · Financial Tracking Service",
    source_url: countryUrl,
  };
}

/** Emit only when at least 8 countries and 2 observations per country survive. */
function pack(s: IndicatorSpec, raw: Map<string, Array<{ year: number; value: number }>>): IndicatorData | null {
  const byCountry = new Map<string, SeriesPoint[]>();
  for (const [iso3, points] of raw) {
    const series = toSeries(points);
    if (series.length >= 2) byCountry.set(iso3, series);
  }
  if (byCountry.size < 8) {
    console.warn(`  [fts] ${s.id}: only ${byCountry.size} geos — under the floor, dropped`);
    return null;
  }
  return { spec: s, byCountry };
}

/** World Bank SP.POP.TOTL for the per-capita denominator (keyless, one request). */
async function population(): Promise<Map<string, Map<number, number>>> {
  const out = new Map<string, Map<number, number>>();
  const url =
    `https://api.worldbank.org/v2/country/${ISO3_COUNTRIES.join(";")}` +
    `/indicator/SP.POP.TOTL?format=json&per_page=2000&date=${MIN_YEAR}:${MAX_YEAR}`;
  const j = await getJson<any[]>(url);
  const rows = Array.isArray(j) && Array.isArray(j[1]) ? j[1] : [];
  for (const r of rows) {
    const iso3 = r?.countryiso3code;
    const year = Number(r?.date);
    const value = r?.value;
    if (!iso3 || !Number.isFinite(year) || typeof value !== "number" || value <= 0) continue;
    if (!out.has(iso3)) out.set(iso3, new Map());
    out.get(iso3)!.set(year, value);
  }
  if (out.size < 20) console.warn(`  [fts] population denominator thin: ${out.size} geos`);
  return out;
}

/**
 * Appeal coverage. `GET /v2/public/plan?year=Y` lists every humanitarian plan
 * with `revisedRequirements`; `GET /v1/public/fts/flow?planId=X` gives the
 * funding actually received against it. Only plans with exactly ONE admin-0
 * location, and that location a Futuros country, are used — regional plans
 * (RMRP) carry no per-country requirement split. Where a country has more than
 * one appeal in a year (Haiti 2016 had two), requirements and funding are summed
 * before dividing, never averaged.
 */
async function appealCoverage(): Promise<Map<string, Array<{ year: number; value: number }>>> {
  const years: number[] = [];
  for (let y = 2005; y <= MAX_YEAR; y++) years.push(y);
  const iso = new Set<string>(ISO3_COUNTRIES);

  type Plan = { id: number; iso3: string; year: number; requirements: number };
  const plans: Plan[] = [];
  await mapLimit(years, CONCURRENCY, async (year) => {
    const j = await getJson<{ data: any[] }>(`${PLAN_API}/plan?year=${year}`);
    for (const p of j?.data ?? []) {
      const locs = (p?.locations ?? []).filter((l: any) => l?.adminLevel === 0);
      if (locs.length !== 1 || !iso.has(locs[0]?.iso3)) continue;
      const requirements = Number(p?.revisedRequirements ?? p?.origRequirements);
      if (!Number.isFinite(requirements) || requirements <= 0) continue;
      plans.push({ id: p.id, iso3: locs[0].iso3, year, requirements });
    }
  });

  const agg = new Map<string, { req: number; funded: number }>();
  await mapLimit(plans, CONCURRENCY, async (p) => {
    const j = await getJson<FlowResponse>(`${FTS_API}/fts/flow?planId=${p.id}&limit=1`);
    const funded = j?.data?.incoming?.fundingTotal;
    if (typeof funded !== "number") return;
    const key = `${p.iso3}|${p.year}`;
    const cur = agg.get(key) ?? { req: 0, funded: 0 };
    cur.req += p.requirements;
    cur.funded += funded;
    agg.set(key, cur);
  });

  const out = new Map<string, Array<{ year: number; value: number }>>();
  for (const [key, v] of agg) {
    if (v.req <= 0) continue;
    const [iso3, y] = key.split("|");
    if (!out.has(iso3)) out.set(iso3, []);
    // A genuine 0 IS kept here: the appeal existed and drew no reported funding.
    out.get(iso3)!.push({ year: Number(y), value: Math.round((100 * v.funded) / v.req * 10) / 10 });
  }
  return out;
}

export const ochaFtsAdapter: Adapter = {
  name: "ocha-fts",
  async run(): Promise<IndicatorData[]> {
    const years: number[] = [];
    for (let y = MIN_YEAR; y <= MAX_YEAR; y++) years.push(y);

    const tasks: Array<{ iso3: string; year: number }> = [];
    for (const iso3 of ISO3_COUNTRIES) for (const year of years) tasks.push({ iso3, year });

    const received = new Map<string, Array<{ year: number; value: number }>>();
    const provided = new Map<string, Array<{ year: number; value: number }>>();
    const flowCount = new Map<string, Array<{ year: number; value: number }>>();

    let failures = 0;
    await mapLimit(tasks, CONCURRENCY, async ({ iso3, year }) => {
      const j = await getJson<FlowResponse>(
        `${FTS_API}/fts/flow?countryISO3=${iso3}&year=${year}&limit=1`,
      );
      if (!j?.data?.incoming) {
        failures++;
        return;
      }
      const { incoming, outgoing } = j.data;
      // 0 = "nothing reported to FTS", which is not an observed zero. Skipped.
      if (incoming.fundingTotal > 0) {
        if (!received.has(iso3)) received.set(iso3, []);
        received.get(iso3)!.push({ year, value: incoming.fundingTotal });
      }
      if (incoming.flowCount > 0) {
        if (!flowCount.has(iso3)) flowCount.set(iso3, []);
        flowCount.get(iso3)!.push({ year, value: incoming.flowCount });
      }
      if (outgoing?.fundingTotal > 0) {
        if (!provided.has(iso3)) provided.set(iso3, []);
        provided.get(iso3)!.push({ year, value: outgoing.fundingTotal });
      }
    });
    if (failures) console.warn(`  [fts] ${failures}/${tasks.length} country-year requests failed`);
    if (!received.size) {
      console.warn("  [fts] no funding data returned — skipping source");
      return [];
    }

    const pop = await population();
    const perCapita = new Map<string, Array<{ year: number; value: number }>>();
    for (const [iso3, points] of received) {
      const byYear = pop.get(iso3);
      if (!byYear) continue;
      const rows = points
        .filter((p) => byYear.has(p.year))
        .map((p) => ({ year: p.year, value: Math.round((p.value / byYear.get(p.year)!) * 100) / 100 }));
      if (rows.length) perCapita.set(iso3, rows);
    }

    let coverage = new Map<string, Array<{ year: number; value: number }>>();
    try {
      coverage = await appealCoverage();
    } catch (e) {
      console.warn(`  [fts] appeal coverage failed: ${(e as Error).message}`);
    }

    const out: Array<IndicatorData | null> = [
      pack(
        spec({
          id: "fts_humanitarian_funding_received_usd",
          label_es: "Financiamiento humanitario recibido (flujos entrantes reportados a FTS)",
          label_en: "Incoming humanitarian funding reported to FTS",
          unit: "US$ corrientes",
          good_direction: "neutral",
          pillars: ["cohesion-social-inclusion"],
          citation_prefix: "ochafts-recv",
        }),
        received,
      ),
      pack(
        spec({
          id: "fts_humanitarian_funding_received_per_capita_usd",
          label_es: "Financiamiento humanitario recibido por habitante",
          label_en: "Incoming humanitarian funding reported to FTS, per capita",
          unit: "US$ por habitante",
          good_direction: "neutral",
          pillars: ["cohesion-social-inclusion"],
          citation_prefix: "ochafts-pc",
        }),
        perCapita,
      ),
      pack(
        spec({
          id: "fts_humanitarian_funding_flows",
          label_es: "Número de flujos de financiamiento humanitario entrantes reportados",
          label_en: "Number of incoming humanitarian funding flows reported to FTS",
          unit: "flujos reportados",
          good_direction: "neutral",
          pillars: ["cohesion-social-inclusion"],
          citation_prefix: "ochafts-flows",
        }),
        flowCount,
      ),
      pack(
        spec({
          id: "fts_humanitarian_funding_provided_usd",
          label_es: "Financiamiento humanitario aportado como donante (flujos salientes)",
          label_en: "Outgoing humanitarian funding reported to FTS (country as donor)",
          unit: "US$ corrientes",
          good_direction: "up",
          pillars: ["gobernanza-democratica"],
          citation_prefix: "ochafts-prov",
        }),
        provided,
      ),
      pack(
        spec({
          id: "fts_appeal_funding_coverage_pct",
          label_es: "Cobertura del llamamiento humanitario (financiamiento recibido sobre requerimientos revisados)",
          label_en: "Appeal funding coverage: funding received as % of revised requirements",
          unit: "% de los requerimientos",
          good_direction: "up",
          pillars: ["cohesion-social-inclusion"],
          citation_prefix: "ochafts-cov",
        }),
        coverage,
      ),
    ];

    return out.filter((d): d is IndicatorData => d !== null);
  },
};
