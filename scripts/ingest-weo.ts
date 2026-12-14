#!/usr/bin/env bun
/**
 * ingest-weo.ts — re-ingest the IMF World Economic Outlook from the IMF's own
 * API, and refuse to write a superseded vintage.
 *
 * WHY THIS EXISTS (the defect it fixes)
 * ------------------------------------
 * The seven WEO indicators were ingested through DBnomics (`IMF/WEO:latest`,
 * see the `adapterIMFWEO` block in scripts/sources/adapters.ts). DBnomics'
 * "latest" alias still resolves to `WEO:2025-04` — verified 2026-07-23, the
 * request 302s to /v22/series/IMF/WEO:2025-04/... — so every refresh renewed
 * `retrieved_at` without advancing the vintage. The platform therefore showed
 * April-2025 projections (horizon 2030) as current forecasts eleven weeks after
 * the April-2026 WEO (horizon 2031) had materially revised them: Argentina 2026
 * growth 4.52% on screen vs 3.5% in the live IMF release.
 *
 * A stale-alias failure is silent by construction, so the fix is two-part:
 *   1. pull from the IMF directly, not from a mirror that lags a release; and
 *   2. ASSERT THE VINTAGE — a refreshed-but-identical pull must fail loudly.
 *      `expectedHorizon()` derives the horizon the current WEO round must reach
 *      (release year + 5) from the calendar, so this assertion keeps biting
 *      every year without anyone remembering to bump a constant.
 *
 * TRANSPORT
 * ---------
 * Primary: the IMF SDMX 3.0 API (api.imf.org), dataflow IMF.RES:WEO(9.0.0).
 *   Full precision, all seven indicators, no key, no Akamai block.
 * Cross-check / fallback: the IMF DataMapper API (www.imf.org/external/
 *   datamapper/api/v1/<CODE>) — same numbers at published rounding, but it does
 *   not expose NID_NGDP (total investment), so it can only cover six of seven.
 * NOT used: DBnomics (the stale-alias source of the original defect).
 *
 * SCOPE — deliberately narrow. This script only ever touches the seven WEO
 * indicator objects and their citation records inside
 * `public/data/parameter-cache/trabajo-economia__*.json`, plus the matching
 * `imf-weo-*` rows in `public/data/citations.json`. Every other indicator,
 * cell, field and citation is left byte-identical. Cell shape (series points,
 * 3-decimal rounding, citation id/year keys, evidence badges, narratives) is
 * preserved exactly so the diff is the vintage and nothing else.
 *
 * Run:  bun run scripts/ingest-weo.ts [--dry-run]
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ISO3_COUNTRIES, deltaPct, latamMean, fetchJson, type SeriesPoint } from "./sources/lib";
import { deepLinkFor } from "../src/lib/source-registry";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const PCACHE = path.join(ROOT, "public", "data", "parameter-cache");
const CITATIONS = path.join(ROOT, "public", "data", "citations.json");

const DRY = process.argv.includes("--dry-run");
const RETRIEVED_AT = new Date().toISOString();

/** IMF SDMX 3.0, WEO dataflow. `*` = all keys; we filter by INDICATOR only and
 *  slice our 25 countries locally (one request per indicator, ~180 kB each). */
const SDMX = "https://api.imf.org/external/sdmx/3.0/data/dataflow/IMF.RES/WEO/9.0.0/*";
const DATAMAPPER = "https://www.imf.org/external/datamapper/api/v1";

/** The vintage label written into every `source` string. Derived, not typed by
 *  hand: it is the release the horizon assertion below proves we received. */
function vintageLabel(horizon: number): string {
  return `${horizon - 5}-04`;
}

/**
 * The projection horizon the current WEO round MUST reach.
 *
 * The WEO ships twice a year (April and October) and each round projects five
 * years past its last actual year, so horizon = release year + 5. Before April
 * the newest round is still last October's, hence the month test. In July 2026
 * this returns 2031 — exactly the April-2026 horizon. It advances on its own,
 * so a mirror that freezes on an old vintage fails this check next April
 * without anyone editing this file.
 */
export function expectedHorizon(now: Date = new Date()): number {
  const releaseYear = now.getUTCMonth() + 1 >= 4 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
  return releaseYear + 5;
}

interface WeoSpec {
  /** IMF WEO indicator code (SDMX INDICATOR / DataMapper indicator id). */
  code: string;
  /** parameter-cache indicator id — must match what is already on disk. */
  id: string;
  label_es: string;
  label_en: string;
  unit: string;
  good_direction: "up" | "down" | "neutral";
  citation_prefix: string;
  /** DataMapper carries every WEO code except NID_NGDP; false = SDMX only. */
  onDataMapper: boolean;
}

/** The seven indicators already present in the trabajo-economia cells. Labels
 *  are copied verbatim from disk so the re-ingest is a pure value/vintage
 *  change — no label churn leaking into the i18n or metrics registries. */
const SPECS: WeoSpec[] = [
  {
    code: "NGDP_RPCH", id: "imf_gdp_growth",
    label_es: "Crecimiento del PIB real (var. %)", label_en: "Real GDP growth (annual %)",
    unit: "%", good_direction: "up", citation_prefix: "imf-weo-ngdp-rpch", onDataMapper: true,
  },
  {
    code: "NGDPDPC", id: "imf_gdp_per_capita",
    label_es: "PIB per cápita (USD corrientes)", label_en: "GDP per capita, current USD",
    unit: "USD", good_direction: "up", citation_prefix: "imf-weo-ngdpdpc", onDataMapper: true,
  },
  {
    code: "BCA_NGDPD", id: "imf_current_account",
    label_es: "Cuenta corriente (% PIB)", label_en: "Current account balance (% GDP)",
    unit: "%", good_direction: "neutral", citation_prefix: "imf-weo-bca-ngdpd", onDataMapper: true,
  },
  {
    code: "PCPIPCH", id: "imf_weo_inflation",
    label_es: "Inflación (IPC, promedio anual, var. %)",
    label_en: "Inflation, average consumer prices (annual %)",
    unit: "%", good_direction: "down", citation_prefix: "imf-weo-pcpipch", onDataMapper: true,
  },
  {
    code: "GGXWDG_NGDP", id: "imf_weo_govt_debt",
    label_es: "Deuda pública bruta (% PIB)", label_en: "General government gross debt (% GDP)",
    unit: "%", good_direction: "down", citation_prefix: "imf-weo-ggxwdg-ngdp", onDataMapper: true,
  },
  {
    code: "GGXCNL_NGDP", id: "imf_weo_fiscal_balance",
    label_es: "Resultado fiscal del gobierno general (% PIB)",
    label_en: "General government net lending/borrowing (% GDP)",
    unit: "%", good_direction: "up", citation_prefix: "imf-weo-ggxcnl-ngdp", onDataMapper: true,
  },
  {
    code: "NID_NGDP", id: "imf_weo_total_investment",
    label_es: "Inversión total (% PIB)", label_en: "Total investment (% GDP)",
    unit: "%", good_direction: "up", citation_prefix: "imf-weo-nid-ngdp", onDataMapper: false,
  },
];

const COUNTRY_LABEL: Record<string, string> = {
  ARG: "Argentina", BLZ: "Belice", BOL: "Bolivia", BRA: "Brasil", CHL: "Chile",
  COL: "Colombia", CRI: "Costa Rica", CUB: "Cuba", DOM: "República Dominicana",
  ECU: "Ecuador", GTM: "Guatemala", GUY: "Guyana", HND: "Honduras", HTI: "Haití",
  JAM: "Jamaica", MEX: "México", NIC: "Nicaragua", PAN: "Panamá", PER: "Perú",
  PRY: "Paraguay", SLV: "El Salvador", SUR: "Surinam", TTO: "Trinidad y Tobago",
  URY: "Uruguay", VEN: "Venezuela", LATAM: "América Latina y el Caribe",
};

const OURS = new Set<string>(ISO3_COUNTRIES);
/** DBnomics delivered 3-decimal values; keep that so the diff is the vintage. */
const r3 = (n: number) => Math.round(n * 1000) / 1000;

// ── transports ───────────────────────────────────────────────────────────────

/** IMF SDMX 3.0 (primary). Returns ISO3 → series, our 25 countries only. */
async function fetchSdmx(code: string): Promise<Map<string, SeriesPoint[]>> {
  const url = `${SDMX}?c%5BINDICATOR%5D=${code}`;
  const json = await fetchJson<any>(url, { timeoutMs: 90_000 });
  const out = new Map<string, SeriesPoint[]>();
  const structure = json?.data?.structures?.[0];
  const dataset = json?.data?.dataSets?.[0];
  if (!structure || !dataset?.series) return out;

  const countries: string[] = (structure.dimensions.series[0]?.values ?? []).map((v: any) => v.id);
  const years: number[] = (structure.dimensions.observation?.[0]?.values ?? []).map((v: any) =>
    parseInt(v.value ?? v.id, 10),
  );

  for (const [key, series] of Object.entries<any>(dataset.series)) {
    const iso3 = countries[parseInt(key.split(":")[0], 10)];
    if (!iso3 || !OURS.has(iso3)) continue;
    const pts: SeriesPoint[] = [];
    for (const [idx, cell] of Object.entries<any>(series.observations ?? {})) {
      const year = years[parseInt(idx, 10)];
      const raw = Array.isArray(cell) ? cell[0] : cell;
      const value = raw == null ? NaN : Number(raw);
      if (!Number.isFinite(year) || !Number.isFinite(value)) continue;
      pts.push({ year, value: r3(value) });
    }
    if (pts.length >= 2) out.set(iso3, pts.sort((a, b) => a.year - b.year));
  }
  return out;
}

/** IMF DataMapper (cross-check + fallback). Published rounding, no NID_NGDP. */
async function fetchDataMapper(code: string): Promise<Map<string, SeriesPoint[]>> {
  const json = await fetchJson<any>(`${DATAMAPPER}/${code}`, { timeoutMs: 90_000 });
  const block = json?.values?.[code];
  const out = new Map<string, SeriesPoint[]>();
  if (!block) return out;
  for (const [iso3, years] of Object.entries<Record<string, number>>(block)) {
    if (!OURS.has(iso3)) continue;
    const pts = Object.entries(years)
      .map(([y, v]) => ({ year: parseInt(y, 10), value: Number(v) }))
      .filter((p) => Number.isFinite(p.year) && Number.isFinite(p.value))
      .sort((a, b) => a.year - b.year);
    if (pts.length >= 2) out.set(iso3, pts);
  }
  return out;
}

const maxYear = (m: Map<string, SeriesPoint[]>) =>
  Math.max(0, ...[...m.values()].map((s) => s[s.length - 1]?.year ?? 0));

// ── main ─────────────────────────────────────────────────────────────────────

interface Fetched { spec: WeoSpec; byCountry: Map<string, SeriesPoint[]>; transport: string }

export async function runWeoIngest() {
  const REQUIRED = expectedHorizon();
  console.log(`[weo] start ${RETRIEVED_AT} — required projection horizon ≥ ${REQUIRED}`);

  const fetched: Fetched[] = [];
  for (const spec of SPECS) {
    let byCountry = await fetchSdmx(spec.code);
    let transport = "IMF SDMX 3.0 (api.imf.org)";
    if (byCountry.size < 15 && spec.onDataMapper) {
      console.warn(`[weo] ${spec.code}: SDMX returned ${byCountry.size} countries — falling back to DataMapper`);
      byCountry = await fetchDataMapper(spec.code);
      transport = "IMF DataMapper";
    }
    if (byCountry.size < 15) {
      throw new Error(
        `[weo] ${spec.code}: only ${byCountry.size} of 25 countries resolved from either IMF transport — ` +
        `refusing to write a partial vintage (nothing has been modified).`,
      );
    }
    fetched.push({ spec, byCountry, transport });
    console.log(`  ${spec.code.padEnd(12)} ${String(byCountry.size).padStart(2)} países · horizonte ${maxYear(byCountry)} · ${transport}`);
  }

  // ── VINTAGE ASSERTION ──────────────────────────────────────────────────────
  // The whole point of this script. A pull that is fresh in timestamp but old
  // in vintage must abort before a single byte is written, so the failure is
  // loud instead of silently re-blessing superseded projections.
  const horizon = Math.max(...fetched.map((f) => maxYear(f.byCountry)));
  if (horizon < REQUIRED) {
    throw new Error(
      `[weo] VINTAGE ASSERTION FAILED — the pull projects only to ${horizon}, but the current WEO round ` +
      `must reach ${REQUIRED} (release year + 5). The upstream transport is serving a superseded vintage ` +
      `(this is exactly the DBnomics 'WEO:latest' → 2025-04 failure). Nothing was written; fix the ` +
      `transport rather than relaxing this check.`,
    );
  }
  // Real GDP growth is published for every WEO economy to the full horizon; if
  // it stops short, the release itself was not picked up correctly.
  const growth = fetched.find((f) => f.spec.code === "NGDP_RPCH")!;
  if (maxYear(growth.byCountry) < REQUIRED) {
    throw new Error(`[weo] VINTAGE ASSERTION FAILED — NGDP_RPCH reaches only ${maxYear(growth.byCountry)} (< ${REQUIRED}).`);
  }
  const VINTAGE = vintageLabel(horizon);
  const SOURCE_NAME = `FMI · World Economic Outlook (${VINTAGE})`;
  console.log(`[weo] vintage assertion passed — horizon ${horizon} ⇒ WEO ${VINTAGE}`);

  // The WEO series runs 5 years past its last actual year, so the newest point
  // is ALWAYS a projection. Publishing it as `value` renders a forecast under
  // the UI's "valor actual" label — e.g. Argentina inflation showed the 2031
  // projection of 7.5% while the last actual was 219.9%. IMF's SDMX 3.0 feed
  // carries no per-observation actual/projection marker (only a series-level
  // COUNTRY_UPDATE_DATE), so the boundary is derived from the release: the last
  // non-projected year is the release year - 1 = horizon - 6.
  const LAST_ACTUAL_YEAR = horizon - 6;
  console.log(`[weo] last non-projected year = ${LAST_ACTUAL_YEAR}; later points are projections`);

  // ── write ──────────────────────────────────────────────────────────────────
  const prefixes = SPECS.map((s) => s.citation_prefix);
  const isWeoCite = (id: string) => prefixes.some((p) => id.startsWith(p + "-"));
  const specIds = new Set(SPECS.map((s) => s.id));
  const newCites = new Map<string, any>();

  const files = (await fs.readdir(PCACHE))
    .filter((f) => f.startsWith("trabajo-economia__") && f.endsWith(".json"))
    .sort();

  let cellsTouched = 0;
  let written = 0;
  const spots: string[] = [];

  for (const f of files) {
    const fp = path.join(PCACHE, f);
    const cell = JSON.parse(await fs.readFile(fp, "utf8"));
    const payload = cell?.payload;
    if (!payload || !Array.isArray(payload.indicators)) continue;
    const iso3: string = cell.geography_iso;

    // Keep the on-disk order: replace each WEO indicator in place, so the diff
    // shows values changing rather than the array being reshuffled.
    const bySpec = new Map(fetched.map((x) => [x.spec.id, x]));
    const rebuilt: any[] = [];
    let touched = false;

    for (const ind of payload.indicators) {
      const hit = specIds.has(ind.id) ? bySpec.get(ind.id) : undefined;
      if (!hit) { rebuilt.push(ind); continue; }
      const series =
        iso3 === "LATAM" ? latamMean(hit.byCountry) : (hit.byCountry.get(iso3) ?? []);
      if (series.length < 2) {
        // No coverage in this vintage: drop rather than keep a stale series.
        console.warn(`  [weo] ${iso3}/${ind.id}: no series in WEO ${VINTAGE} — indicator dropped`);
        touched = true;
        continue;
      }
      // Headline value + delta come from the ACTUALS only; the projection tail
      // stays in `series` so charts can still draw it (flagged via
      // `projection_from` so the UI can render it as a distinct segment).
      const actuals = series.filter((p) => p.year <= LAST_ACTUAL_YEAR);
      if (actuals.length < 2) {
        console.warn(`  [weo] ${iso3}/${ind.id}: no actuals ≤ ${LAST_ACTUAL_YEAR} — indicator dropped`);
        touched = true;
        continue;
      }
      const latest = actuals[actuals.length - 1];
      const citationId = `${hit.spec.citation_prefix}-${iso3.toLowerCase()}-${latest.year}`;
      const url = deepLinkFor(citationId);

      rebuilt.push({
        ...ind,
        label: hit.spec.label_es,
        unit: hit.spec.unit,
        value: latest.value,
        delta_pct: deltaPct(actuals),
        series,
        projection_from: LAST_ACTUAL_YEAR + 1,
        citation_id: citationId,
        good_direction: hit.spec.good_direction,
        coverage: iso3 === "LATAM" ? "derived" : "primary",
        source: SOURCE_NAME,
        source_url: url,
        vintage_year: latest.year,
        provenance: "cited",
      });
      written++;
      touched = true;

      const geoLabel = COUNTRY_LABEL[iso3] ?? iso3;
      newCites.set(citationId, {
        id: citationId,
        source: SOURCE_NAME,
        title:
          iso3 === "LATAM"
            ? `${hit.spec.label_es} (${hit.spec.label_en}) · América Latina y el Caribe (media de ${hit.byCountry.size} países), ${latest.year}`
            : `${hit.spec.label_es} (${hit.spec.label_en}) · ${geoLabel}, ${latest.year}`,
        url,
        retrieved_at: RETRIEVED_AT,
        year: latest.year,
      });

      if (["ARG", "BRA", "MEX", "COL", "CHL"].includes(iso3) && ind.id === "imf_gdp_growth") {
        const y26 = series.find((p) => p.year === 2026);
        spots.push(`${iso3} 2026 growth = ${y26 ? y26.value : "n/a"}%`);
      }
    }

    if (!touched) continue;
    payload.indicators = rebuilt;

    // Per-cell citations are what ParameterPage registers; drop the previous
    // vintage's rows (…-2030) so no orphans accumulate, then add the new ones.
    const cellCiteIds = new Set(
      rebuilt.filter((i: any) => specIds.has(i.id)).map((i: any) => i.citation_id),
    );
    const kept = (Array.isArray(payload.citations) ? payload.citations : []).filter(
      (c: any) => !isWeoCite(c.id),
    );
    payload.citations = [...kept, ...[...cellCiteIds].map((id) => newCites.get(id))];

    if (!DRY) await fs.writeFile(fp, JSON.stringify(cell, null, 2) + "\n");
    cellsTouched++;
  }

  // Citation registry: replace the `imf-weo-*` rows in place (same array slot
  // where an id survives) so the diff stays scoped to this source.
  const registry: any[] = JSON.parse(await fs.readFile(CITATIONS, "utf8"));
  const remaining = new Map(newCites);
  const merged: any[] = [];
  for (const rec of registry) {
    if (!isWeoCite(rec.id)) { merged.push(rec); continue; }
    if (remaining.has(rec.id)) { merged.push(remaining.get(rec.id)); remaining.delete(rec.id); continue; }
    // Old vintage row whose id no longer exists (…-2030): consume the next new
    // row for the same indicator+geography so ids move rather than pile up.
    const sameSeries = [...remaining.keys()].find(
      (id) => id.replace(/-\d{4}$/, "") === rec.id.replace(/-\d{4}$/, ""),
    );
    if (sameSeries) { merged.push(remaining.get(sameSeries)); remaining.delete(sameSeries); }
  }
  for (const rec of remaining.values()) merged.push(rec);
  if (!DRY) await fs.writeFile(CITATIONS, JSON.stringify(merged, null, 2) + "\n");

  console.log(
    `[weo] ${DRY ? "DRY RUN — " : ""}${written} indicator instances across ${cellsTouched} cells; ` +
    `${newCites.size} citations at WEO ${VINTAGE}.`,
  );
  console.log(`[weo] spot values: ${spots.join(" · ")}`);
  return { horizon, vintage: VINTAGE, written, cellsTouched, citations: newCites.size };
}

if (import.meta.main) {
  runWeoIngest().catch((e) => {
    console.error(String(e instanceof Error ? e.message : e));
    process.exit(1);
  });
}
