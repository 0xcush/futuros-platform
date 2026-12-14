/**
 * ND-GAIN Country Index — full historical series into parameter-cache.
 *
 * `scripts/ingest-climate-risk.ts` already pulls the ND-GAIN zip and keeps the
 * LATEST year of vulnerability/readiness/gain in the isolated
 * `public/data/climate-action/risk-inputs.json` side file, feeding one sub-
 * index of the IAC composite. That file deliberately does not touch
 * parameter-cache (see its own header note on append-point collisions), so
 * ND-GAIN never reaches `get_parameter_data` (the chat tool reads
 * `public/data/parameter-cache/**`) and carries no history for the region.
 *
 * This adapter reads the SAME verified zip
 * (gain.nd.edu/assets/647440/ndgain_countryindex_2026.zip) but the full
 * 1995-2024 matrices instead of the latest column, and returns one
 * SeriesPoint[] per country per series — a real 30-year trend, not a single
 * point — for `ingest-multisource.ts` to append.
 *
 * Zip layout (unzip -Z1, verified live 2026-08-24; note the literal space in
 * "resources 2/", not a typo):
 *   resources 2/gain/gain.csv                — composite score, 0-100
 *   resources 2/readiness/readiness.csv       — readiness sub-index, 0-1
 *   resources 2/vulnerability/vulnerability.csv — vulnerability sub-index, 0-1
 * Each is a quoted CSV: "ISO3","Name","1995",…,"2024" — read in memory via
 * `unzipFindCsv` (no shell-out, no temp file), matched by a `(dir/)file.csv`
 * regex so a future edition's directory rename doesn't silently miss it.
 *
 * Deep links: gain.nd.edu itself has no per-country URL, only the aggregate
 * rankings page — but its own rankings page links to the *actual* interactive
 * tool at gain-new.crc.nd.edu, which DOES publish one page per country
 * (`/country/{english-name-slug}`, verified 200 for all 25 LAC geos on
 * 2026-08-24, e.g. /country/brazil, /country/haiti). That per-country page is
 * therefore the honest, more-specific deep link this adapter emits — reusing
 * the exact slugs already verified for RSF (same "lowercase, hyphen-joined
 * English name" convention, cross-checked one by one). The main SOURCES.NDGAIN
 * record's `url_template` (src/lib/source-registry.ts) is upgraded alongside
 * this adapter to resolve the same per-country page, since `ingest-
 * multisource.ts` prefers the registry's link over the adapter's own once one
 * exists — leaving it pointed at the generic rankings page would silently
 * downgrade every citation this adapter produces.
 *
 * Citation ids reuse the EXACT prefix `ingest-climate-risk.ts` already mints
 * (`ndgain-{gain|vulnerability|readiness}-…`), which `inferSourceKey`
 * (src/lib/source-registry.ts) already routes to the `NDGAIN` source record —
 * no new registry key needed.
 */
import {
  type Adapter, type IndicatorData, type IndicatorSpec, type SeriesPoint,
  fetchBuffer, parseCsv, toSeries, unzipFindCsv,
} from "../../lib";

const ISO3 = [
  "ARG", "BLZ", "BOL", "BRA", "CHL", "COL", "CRI", "CUB", "DOM", "ECU", "GTM",
  "GUY", "HND", "HTI", "JAM", "MEX", "NIC", "PAN", "PER", "PRY", "SLV", "SUR",
  "TTO", "URY", "VEN",
] as const;

// Verified live 2026-08-24 with fetchBuffer's default (already browser-like) UA
// and no Referer — unlike some other gain.nd.edu assets, this zip needs neither.
const NDGAIN_ZIP = "https://gain.nd.edu/assets/647440/ndgain_countryindex_2026.zip";

/**
 * gain-new.crc.nd.edu/country/{slug} — identical convention (and, for these
 * 25 geos, byte-identical slugs) to RSF_COUNTRY_SLUGS in src/lib/source-
 * registry.ts. Kept as its own copy (wave-e "one file per source" rule)
 * rather than importing that file's private const.
 */
const NDGAIN_SLUGS: Record<string, string> = {
  ARG: "argentina", BLZ: "belize", BOL: "bolivia", BRA: "brazil", CHL: "chile",
  COL: "colombia", CRI: "costa-rica", CUB: "cuba", DOM: "dominican-republic", ECU: "ecuador",
  GTM: "guatemala", GUY: "guyana", HND: "honduras", HTI: "haiti", JAM: "jamaica",
  MEX: "mexico", NIC: "nicaragua", PAN: "panama", PER: "peru", PRY: "paraguay",
  SLV: "el-salvador", SUR: "suriname", TTO: "trinidad-and-tobago", URY: "uruguay", VEN: "venezuela",
};

function ndgainCountryUrl(iso3: string): string {
  const slug = NDGAIN_SLUGS[iso3];
  return slug
    ? `https://gain-new.crc.nd.edu/country/${slug}`
    : "https://gain.nd.edu/our-work/country-index/rankings/";
}

interface Pick {
  /** Matched against zip member names as `(^|/)<dir>/<file>\.csv$`. */
  dir: string; file: string;
  id: string; label_es: string; label_en: string; unit: string;
  good_direction: "up" | "down" | "neutral"; citation_prefix: string;
  /** Decimal places: the raw CSV carries ~14 significant digits of noise. */
  decimals: number;
}

const PICKS: Pick[] = [
  {
    dir: "gain", file: "gain",
    id: "ndgain_index", label_es: "Índice ND-GAIN (0–100)", label_en: "ND-GAIN Country Index (0–100)",
    unit: "índice 0–100 (mayor = mejor preparado)", good_direction: "up", citation_prefix: "ndgain-gain",
    decimals: 1,
  },
  {
    dir: "vulnerability", file: "vulnerability",
    id: "ndgain_vulnerability", label_es: "Vulnerabilidad climática (ND-GAIN, 0–1)",
    label_en: "Climate vulnerability (ND-GAIN, 0–1)",
    unit: "índice 0–1 (menor = mejor)", good_direction: "down", citation_prefix: "ndgain-vulnerability",
    decimals: 3,
  },
  {
    dir: "readiness", file: "readiness",
    id: "ndgain_readiness", label_es: "Preparación para adaptarse (ND-GAIN, 0–1)",
    label_en: "Readiness to adapt (ND-GAIN, 0–1)",
    unit: "índice 0–1 (mayor = mejor)", good_direction: "up", citation_prefix: "ndgain-readiness",
    decimals: 3,
  },
];

async function run(): Promise<IndicatorData[]> {
  const buf = await fetchBuffer(NDGAIN_ZIP, { timeoutMs: 120_000 });
  if (!buf) {
    console.warn("  [ndgain] zip download failed");
    return [];
  }
  // gain.nd.edu returns an HTML error page (not a zip) without a browser-like
  // UA + Referer; fetchBuffer's default UA suffices most of the time, but a
  // truncated body is the tell for the rare miss — refuse rather than parse it.
  const zipBuf = Buffer.from(buf);
  if (zipBuf.length < 100_000) {
    console.warn(`  [ndgain] response too small to be the real zip (${zipBuf.length} bytes)`);
    return [];
  }

  const out: IndicatorData[] = [];
  for (const pick of PICKS) {
    const re = new RegExp(`(^|/)${pick.dir}/${pick.file}\\.csv$`);
    const csvBuf = unzipFindCsv(zipBuf, (n) => re.test(n));
    if (!csvBuf) {
      console.warn(`  [ndgain] ${pick.id}: no zip member matching ${pick.dir}/${pick.file}.csv`);
      continue;
    }
    const rows = parseCsv(csvBuf.toString("utf8"));
    if (!rows.length) {
      console.warn(`  [ndgain] ${pick.id}: empty CSV`);
      continue;
    }
    const headers = Object.keys(rows[0]);
    const yearCols = headers.filter((h) => /^\d{4}$/.test(h)).map(Number).sort((a, b) => a - b);
    if (!yearCols.length) {
      console.warn(`  [ndgain] ${pick.id}: no year columns in header (${headers.slice(0, 4).join(",")}…)`);
      continue;
    }

    const scale = 10 ** pick.decimals;
    const byCountry = new Map<string, SeriesPoint[]>();
    for (const r of rows) {
      const iso = r.ISO3;
      if (!iso || !(ISO3 as readonly string[]).includes(iso)) continue;
      const pts = yearCols.map((year) => {
        const raw = r[String(year)];
        const v = raw === "" || raw == null ? null : Number(raw);
        return { year, value: v == null ? null : Math.round(v * scale) / scale };
      });
      const series = toSeries(pts);
      if (series.length >= 2) byCountry.set(iso, series);
    }

    if (byCountry.size < 8) {
      console.warn(`  [ndgain] ${pick.id}: only ${byCountry.size} countries — skipped`);
      continue;
    }

    const spec: IndicatorSpec = {
      id: pick.id,
      label_es: pick.label_es,
      label_en: pick.label_en,
      unit: pick.unit,
      good_direction: pick.good_direction,
      pillars: ["medio-ambiente-clima"],
      source_key: "NDGAIN",
      source_name: "ND-GAIN · Índice de país (Universidad de Notre Dame)",
      citation_prefix: pick.citation_prefix,
      source_url: ndgainCountryUrl,
    };
    out.push({ spec, byCountry });
    console.log(`  [ndgain] ${pick.id}: ${byCountry.size}/${ISO3.length} countries, years ${yearCols[0]}-${yearCols[yearCols.length - 1]}`);
  }

  return out;
}

export const ndgainCountryIndexAdapter: Adapter = { name: "ndgain-country-index", run };
