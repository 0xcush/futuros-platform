/**
 * Internet measurement — RIPEstat country resource stats + M-Lab NDT statistics.
 *
 * Futuros already knows how many people USE the internet (ITU/OWID/CEPAL, plus
 * every national regulator) and, since the Cloudflare Radar adapter landed, what
 * the median connection feels like in 2023-2025. What no wired source carries is
 * the *supply side of the network itself*: how many autonomous systems a country
 * actually announces to the global routing table, how much address space those
 * ASes route, how much of it is IPv6, and — the equity half — how far the bottom
 * of the speed distribution sits below the middle. Those are infrastructure
 * sovereignty facts (who operates the network in this jurisdiction) rather than
 * adoption facts (who buys a subscription).
 *
 * Two independent publishers, two adapters, one module because they answer the
 * same question from two ends of the wire.
 *
 * ── (a) RIPEstat `country-resource-stats` (keyless, verified live 2026-08-18) ──
 *   https://stat.ripe.net/data/country-resource-stats/data.json
 *       ?resource=<ISO2>&starttime=2016-01-01&endtime=2026-01-01&resolution=1w
 *   → 200, ~124 kB, `data.stats[]` = 522 weekly rows for every one of the 25
 *     Futuros geos (2016-01-04 … 2025-12-29). No key, no cookie, ~4.6 s of
 *     server-side process time per country (`process_time` in the envelope), so
 *     the sweep is run at low concurrency to stay polite.
 *
 *   Shape gotchas, all measured on the real responses:
 *     - `resolution` accepts 5m/1h/1d/1w only. `1y` returns HTTP 400, so the
 *       annual fold has to happen here, not server-side.
 *     - **`v4_prefixes_stats` and `v6_prefixes_stats` are the sentinel -1 in ALL
 *       522 weeks of ALL 25 countries** (measured, not assumed). They are the
 *       registry-allocation counterparts of the RIS columns and are simply not
 *       populated for these geos → both are dropped. `asns_stats` IS populated
 *       everywhere (never -1), so the registered-ASN series ships.
 *     - At `1w` the row is the **average over that week**, not a snapshot: BRA's
 *       last week reads `v4_prefixes_ris: 57992.5`. Fractional values are real,
 *       not a parse bug.
 *     - `stats_date` is an ISO timestamp (`2016-01-04T00:00:00`); the year is
 *       the first 4 characters.
 *   Annual fold: **median of that year's weekly values** (stated in every
 *   label), and a year is only emitted with ≥ 26 weekly rows so a partial year
 *   can never masquerade as a full one. The window stops at 2025-12-31: 2026 is
 *   in progress and would be a partial year by construction.
 *
 * ── (b) M-Lab NDT open statistics (keyless GCS reads, verified live 2026-08-18) ─
 *   https://statistics.measurementlab.net/v0/<CONTINENT>/<ISO2>/<YEAR>/histogram_daily_stats.json
 *   → 200, ~2.2 MB per country-year. Anonymous public bucket
 *     (`statistics-mlab-oti`), no key, no account.
 *
 *   Shape gotchas, all measured:
 *     - The path segment before the ISO2 is the **continent code**, so a plain
 *       ISO2 loop 404s. NA for the 13 Central-American/Caribbean geos, SA for
 *       the 12 South-American ones (map below, each verified by listing the
 *       bucket prefix).
 *     - The file is a **histogram**, not a daily table: ~8 rows per date, one
 *       per speed bucket. The daily aggregates (`download_MED`, `upload_MED`,
 *       `download_Q25/Q75`, `download_minRTT_MED`, `dl_samples_day`) are
 *       **repeated identically on every bucket row of that date** — verified:
 *       0 dates with conflicting values across 7 country-years. So the reader
 *       collapses to one record per date and ignores the bucket columns.
 *     - **The panel is still frozen (rechecked 2026-10-15).** There is no 2025
 *       or 2026 folder (404) and every 2024 country folder still stops at
 *       2024-03-26 (86 days) — AR/BR/MX/HT included. This ships as a static
 *       historical layer, 2020-2023, four complete years; 2024 is dropped as a
 *       partial year (< MLAB_MIN_DAYS=180), not shipped as an observation.
 *     - Sample volumes differ by three orders of magnitude (BRA 2023:
 *       37.8 M tests; CUB 2022: 5,303). NDT is a self-selected sample of people
 *       who chose to run a speed test — it is not a probability sample of
 *       connections, which the methodology states plainly.
 *   Annual fold: **median of the daily values** (stated in every label), with a
 *   ≥ 180-day floor per country-year.
 *
 * ── Deliberate omissions (duplicates of facts the corpus already carries) ─────
 *   - `download_MED` → duplicates `cloudflare_internet_bandwidth` ("Ancho de
 *     banda de internet (mediana, IQI)", Mbps, 2023-2025). Same concept, other
 *     platform; the rule is one copy per fact, so the median download is NOT
 *     shipped and only the distribution's tails (P25/P75) and the upload side
 *     are.
 *   - `download_minRTT_MED` / `upload_minRTT_MED` → duplicate
 *     `cloudflare_internet_latency` ("Latencia de internet (mediana, IQI)", ms).
 *     Dropped for the same reason.
 *   - `dl_samples_day` (test volume) → an artifact of how popular the speed test
 *     is in a country, not a fact about the country. Not shipped.
 *   - The bucket's per-ADM1 folders (`v0/SA/BR/BR-AC/…`) exist and are free, but
 *     this ingest is country-level; left for a subnational pass.
 *   - `apnic_ipv6_capable` (already wired) measures IPv6 on the CLIENT side —
 *     what share of end users can reach an IPv6 destination. `ripe_routed_ipv6_prefixes`
 *     counts IPv6 prefixes announced by the country's networks: the operator
 *     side of the same transition, and a different number entirely.
 *
 * Licences: M-Lab test data is dedicated to the public domain (CC0, stated at
 * measurementlab.net/data). RIPEstat is a free public data service of the RIPE
 * NCC with no CC licence asserted on the page; recorded as `open` with that
 * nuance written into the source record.
 */
import {
  ISO3_COUNTRIES, ISO3_TO_ISO2, type Adapter, type IndicatorData,
  type IndicatorSpec, type SeriesPoint, fetchJson, mapLimit,
} from "../../lib";

// ─── shared helpers ─────────────────────────────────────────────────────────

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Round to `d` decimals without introducing float noise in the JSON. */
function round(x: number, d: number): number {
  const f = 10 ** d;
  return Math.round(x * f) / f;
}

function emit(
  spec: IndicatorSpec,
  byCountry: Map<string, SeriesPoint[]>,
  out: IndicatorData[],
): void {
  if (byCountry.size < 8) {
    console.warn(`  [net-measurement] dropping ${spec.id}: only ${byCountry.size} countries (floor is 8)`);
    return;
  }
  out.push({ spec, byCountry });
}

// ─── (a) RIPEstat ───────────────────────────────────────────────────────────

const RIPE_START = "2016-01-01";
/** Exclusive-ish upper bound: the last full year in the panel is 2025. */
const RIPE_END = "2026-01-01";
const RIPE_MAX_YEAR = 2025;
/** A year needs at least half its weeks before it becomes an observation. */
const RIPE_MIN_WEEKS = 26;

function ripeUrl(iso2: string): string {
  return (
    "https://stat.ripe.net/data/country-resource-stats/data.json" +
    `?resource=${iso2}&starttime=${RIPE_START}&endtime=${RIPE_END}&resolution=1w`
  );
}

interface RipeRow {
  stats_date?: string;
  v4_prefixes_ris?: number;
  v6_prefixes_ris?: number;
  asns_ris?: number;
  asns_stats?: number;
}

/**
 * The four RIPEstat columns that are actually populated for LATAM. `field` is
 * the raw key in `data.stats[]`; `decimals` reflects that weekly rows are
 * averages (prefix counts can be fractional, AS counts are kept whole-ish).
 */
const RIPE_PICKS: Array<{
  field: keyof RipeRow;
  id: string;
  label_es: string;
  label_en: string;
  unit: string;
  good_direction: "up" | "down" | "neutral";
  pillars: string[];
  decimals: number;
}> = [
  {
    field: "asns_ris", id: "ripe_routed_asns",
    label_es: "Sistemas autónomos (ASN) visibles en la tabla de ruteo global (mediana anual de observaciones semanales)",
    label_en: "Autonomous systems (ASNs) seen in the global routing table (annual median of weekly observations)",
    unit: "ASN", good_direction: "up",
    pillars: ["infraestructura", "innovacion-soberania-tecnologica"], decimals: 1,
  },
  {
    field: "asns_stats", id: "ripe_registered_asns",
    label_es: "Sistemas autónomos (ASN) registrados en el país (mediana anual de observaciones semanales)",
    label_en: "Autonomous systems (ASNs) registered to the country (annual median of weekly observations)",
    unit: "ASN", good_direction: "up",
    pillars: ["infraestructura", "innovacion-soberania-tecnologica"], decimals: 1,
  },
  {
    field: "v4_prefixes_ris", id: "ripe_routed_ipv4_prefixes",
    label_es: "Prefijos IPv4 anunciados en la tabla de ruteo global (mediana anual de observaciones semanales)",
    label_en: "IPv4 prefixes announced in the global routing table (annual median of weekly observations)",
    // Neutral on purpose: growth can be new address space OR de-aggregation of
    // the same space into more specific announcements. The number is a scale
    // measure, not a quality one.
    unit: "prefijos", good_direction: "neutral",
    pillars: ["infraestructura", "innovacion-soberania-tecnologica"], decimals: 1,
  },
  {
    field: "v6_prefixes_ris", id: "ripe_routed_ipv6_prefixes",
    label_es: "Prefijos IPv6 anunciados en la tabla de ruteo global (mediana anual de observaciones semanales)",
    label_en: "IPv6 prefixes announced in the global routing table (annual median of weekly observations)",
    unit: "prefijos", good_direction: "up",
    pillars: ["infraestructura", "innovacion-soberania-tecnologica"], decimals: 1,
  },
];

async function runRipestat(): Promise<IndicatorData[]> {
  // iso3 → field → year → weekly values
  const raw = new Map<string, Map<string, Map<number, number[]>>>();

  await mapLimit([...ISO3_COUNTRIES] as string[], 3, async (iso3) => {
    const iso2 = ISO3_TO_ISO2[iso3];
    if (!iso2) return;
    const json = await fetchJson<{ data?: { stats?: RipeRow[] } }>(ripeUrl(iso2), {
      timeoutMs: 120_000,
    });
    const stats = json?.data?.stats;
    if (!Array.isArray(stats) || !stats.length) {
      console.warn(`  [ripestat] no stats for ${iso3} (${iso2})`);
      return;
    }
    const perField = new Map<string, Map<number, number[]>>();
    for (const row of stats) {
      const year = Number(String(row.stats_date ?? "").slice(0, 4));
      if (!Number.isFinite(year) || year > RIPE_MAX_YEAR) continue;
      for (const pick of RIPE_PICKS) {
        const v = row[pick.field];
        // -1 is RIPEstat's "not available" sentinel, not a value.
        if (typeof v !== "number" || !Number.isFinite(v) || v < 0) continue;
        const byYear = perField.get(pick.field) ?? new Map<number, number[]>();
        perField.set(pick.field, byYear);
        const bucket = byYear.get(year) ?? [];
        byYear.set(year, bucket);
        bucket.push(v);
      }
    }
    raw.set(iso3, perField);
  });

  const out: IndicatorData[] = [];
  for (const pick of RIPE_PICKS) {
    const byCountry = new Map<string, SeriesPoint[]>();
    for (const [iso3, perField] of raw) {
      const byYear = perField.get(pick.field);
      if (!byYear) continue;
      const series: SeriesPoint[] = [];
      for (const [year, vals] of [...byYear.entries()].sort((a, b) => a[0] - b[0])) {
        if (vals.length < RIPE_MIN_WEEKS) continue;
        series.push({ year, value: round(median(vals), pick.decimals) });
      }
      if (series.length >= 2) byCountry.set(iso3, series);
    }
    emit(
      {
        id: pick.id,
        label_es: pick.label_es,
        label_en: pick.label_en,
        unit: pick.unit,
        good_direction: pick.good_direction,
        pillars: pick.pillars,
        source_key: "RIPESTAT",
        source_name: "RIPE NCC · RIPEstat (country resource stats)",
        citation_prefix: `ripestat-${pick.id.replace(/^ripe_/, "").replace(/_/g, "-")}`,
        source_url: (iso3) => ripeUrl(ISO3_TO_ISO2[iso3] ?? "JM"),
      },
      byCountry,
      out,
    );
  }
  return out;
}

export const ripestatAdapter: Adapter = {
  name: "ripestat-country-resources",
  run: async () => {
    try {
      return await runRipestat();
    } catch (e) {
      console.warn(`  [ripestat] failed: ${(e as Error).message}`);
      return [];
    }
  },
};

// ─── (b) M-Lab NDT ──────────────────────────────────────────────────────────

/**
 * M-Lab keys its bucket by CONTINENT/ISO2. Every entry below was verified by
 * listing the bucket prefix (`?prefix=v0/<C>/<ISO2>/&delimiter=/`) — Central
 * America and the Caribbean are NA, the rest SA.
 */
const MLAB_CONTINENT: Record<string, string> = {
  ARG: "SA", BLZ: "NA", BOL: "SA", BRA: "SA", CHL: "SA", COL: "SA", CRI: "NA",
  CUB: "NA", DOM: "NA", ECU: "SA", GTM: "NA", GUY: "SA", HND: "NA", HTI: "NA",
  JAM: "NA", MEX: "NA", NIC: "NA", PAN: "NA", PER: "SA", PRY: "SA", SLV: "NA",
  SUR: "SA", TTO: "NA", URY: "SA", VEN: "SA",
};

/** Complete years only: the 2024 folder stops on 2024-03-26. */
const MLAB_YEARS = [2020, 2021, 2022, 2023];
const MLAB_LATEST_YEAR = 2023;
const MLAB_MIN_DAYS = 180;

function mlabUrl(iso3: string, year: number): string {
  const cont = MLAB_CONTINENT[iso3] ?? "SA";
  const iso2 = ISO3_TO_ISO2[iso3] ?? "BR";
  return `https://statistics.measurementlab.net/v0/${cont}/${iso2}/${year}/histogram_daily_stats.json`;
}

interface MlabRow {
  date?: string;
  upload_MED?: number;
  download_Q25?: number;
  download_Q75?: number;
}

const MLAB_PICKS: Array<{
  field: keyof MlabRow;
  id: string;
  label_es: string;
  label_en: string;
  unit: string;
  good_direction: "up" | "down" | "neutral";
  pillars: string[];
}> = [
  {
    field: "upload_MED", id: "mlab_upload_median_mbps",
    label_es: "Velocidad de subida NDT, mediana (mediana anual de las medianas diarias)",
    label_en: "NDT upload speed, median (annual median of daily medians)",
    unit: "Mbps", good_direction: "up",
    pillars: ["infraestructura", "innovacion-soberania-tecnologica"],
  },
  {
    field: "download_Q25", id: "mlab_download_p25_mbps",
    label_es: "Velocidad de bajada NDT, percentil 25 (mediana anual de los P25 diarios)",
    label_en: "NDT download speed, 25th percentile (annual median of daily P25)",
    unit: "Mbps", good_direction: "up",
    pillars: ["infraestructura", "innovacion-soberania-tecnologica"],
  },
  {
    field: "download_Q75", id: "mlab_download_p75_mbps",
    label_es: "Velocidad de bajada NDT, percentil 75 (mediana anual de los P75 diarios)",
    label_en: "NDT download speed, 75th percentile (annual median of daily P75)",
    unit: "Mbps", good_direction: "up",
    pillars: ["infraestructura", "innovacion-soberania-tecnologica"],
  },
];

async function runMlab(): Promise<IndicatorData[]> {
  // iso3 → field → year → annual value
  const raw = new Map<string, Map<string, Map<number, number>>>();

  const jobs: Array<[string, number]> = [];
  for (const iso3 of ISO3_COUNTRIES) for (const y of MLAB_YEARS) jobs.push([iso3, y]);

  await mapLimit(jobs, 5, async ([iso3, year]) => {
    const rows = await fetchJson<MlabRow[]>(mlabUrl(iso3, year), { timeoutMs: 120_000 });
    if (!Array.isArray(rows) || !rows.length) {
      console.warn(`  [mlab] no rows for ${iso3} ${year}`);
      return;
    }
    // Collapse the histogram: one record per date, daily aggregates repeat.
    const perDate = new Map<string, MlabRow>();
    for (const r of rows) {
      if (typeof r.date === "string" && !perDate.has(r.date)) perDate.set(r.date, r);
    }
    if (perDate.size < MLAB_MIN_DAYS) {
      console.warn(`  [mlab] ${iso3} ${year}: only ${perDate.size} days, skipping`);
      return;
    }
    const daily = [...perDate.values()];
    const perField = raw.get(iso3) ?? new Map<string, Map<number, number>>();
    raw.set(iso3, perField);
    for (const pick of MLAB_PICKS) {
      const vals = daily
        .map((d) => d[pick.field])
        .filter((v): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0);
      if (vals.length < MLAB_MIN_DAYS) continue;
      const byYear = perField.get(pick.field) ?? new Map<number, number>();
      perField.set(pick.field, byYear);
      byYear.set(year, round(median(vals), 3));
    }
  });

  const out: IndicatorData[] = [];
  for (const pick of MLAB_PICKS) {
    const byCountry = new Map<string, SeriesPoint[]>();
    for (const [iso3, perField] of raw) {
      const byYear = perField.get(pick.field);
      if (!byYear) continue;
      const series = [...byYear.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([year, value]) => ({ year, value }));
      if (series.length >= 2) byCountry.set(iso3, series);
    }
    emit(
      {
        id: pick.id,
        label_es: pick.label_es,
        label_en: pick.label_en,
        unit: pick.unit,
        good_direction: pick.good_direction,
        pillars: pick.pillars,
        source_key: "MLAB_NDT",
        source_name: "Measurement Lab (M-Lab) · estadísticas abiertas NDT",
        citation_prefix: `mlabndt-${pick.id.replace(/^mlab_/, "").replace(/_/g, "-")}`,
        source_url: (iso3) => mlabUrl(iso3, MLAB_LATEST_YEAR),
      },
      byCountry,
      out,
    );
  }
  return out;
}

export const mlabNdtAdapter: Adapter = {
  name: "mlab-ndt-statistics",
  run: async () => {
    try {
      return await runMlab();
    } catch (e) {
      console.warn(`  [mlab] failed: ${(e as Error).message}`);
      return [];
    }
  },
};
