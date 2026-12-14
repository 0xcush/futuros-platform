/**
 * Ember monthly electricity CSV — PASS-PARTIAL, incremental to the already-wired
 * annual Ember adapter (scripts/sources/adapters.ts + gap/wave-f/ember-fill.ts).
 *
 * Keyless CC-BY. Filter Area type starting with "Country" (the live file uses
 * "Country or economy") + Electricity generation / Total / Total Generation.
 * In-file LATAM (verified 24 Aug): ARG BOL BRA CHL COL CRI DOM ECU MEX PER SLV URY.
 * Not in file: CUB GTM HTI HND JAM NIC PAN PRY TTO VEN + small Caribbean —
 * those monthly cells are omitted, never invented.
 *
 * The upstream CSV is ~70 MB (was 27.5 MB). Never commit the raw file.
 * https://ember-energy.org/data/monthly-electricity-data/
 */
import { ISO3_COUNTRIES, parseCsv } from "../lib";
import { type HfAdapter, type HfAdapterResult, type HfObservation, periodToTs } from "./types";

export const EMBER_MONTHLY_CSV =
  "https://storage.googleapis.com/emb-prod-bkt-publicdata/public-downloads/monthly_full_release_long_format.csv";

/** Research-verified in-file set. Do not add the missing Caribbean / Andean geos. */
export const EMBER_MONTHLY_IN_FILE = [
  "ARG", "BOL", "BRA", "CHL", "COL", "CRI", "DOM", "ECU", "MEX", "PER", "SLV", "URY",
] as const;

export const EMBER_MONTHLY_NOT_IN_FILE = [
  "CUB", "GTM", "HTI", "HND", "JAM", "NIC", "PAN", "PRY", "TTO", "VEN",
] as const;

const IN_FILE = new Set<string>(EMBER_MONTHLY_IN_FILE);
const ATLAS = new Set<string>(ISO3_COUNTRIES as readonly string[]);
const VERSION = "ember-monthly-total-generation";

export function isCountryAreaType(raw: string): boolean {
  const t = raw.trim();
  return t === "Country" || t === "Country or economy";
}

export function isTotalGeneration(row: Record<string, string>): boolean {
  return (
    (row.Category || "").trim() === "Electricity generation" &&
    (row.Subcategory || "").trim() === "Total" &&
    (row.Variable || "").trim() === "Total Generation" &&
    (row.Unit || "").trim() === "TWh"
  );
}

export function parseEmberMonthlyCsv(text: string, sourceUrl: string, availableTs: string): HfObservation[] {
  if (!text) return [];
  const rows = parseCsv(text);
  const out: HfObservation[] = [];
  for (const r of rows) {
    if (!isCountryAreaType(r["Area type"] || "")) continue;
    if (!isTotalGeneration(r)) continue;
    const iso = (r["ISO 3 code"] || "").trim().toUpperCase();
    if (!ATLAS.has(iso)) continue;
    // Honesty: even if a "not in file" geo appeared later, we only keep the
    // research-verified set unless it is actually present — presence wins,
    // invention never does. Rows for CUB/… simply won't match IN_FILE.
    if (!IN_FILE.has(iso)) continue;
    const date = (r.Date || "").trim();
    const period = date.slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(period)) continue;
    const v = Number(r.Value);
    if (!Number.isFinite(v)) continue;
    out.push({
      iso3: iso,
      period,
      observation_ts: periodToTs(period),
      available_ts: availableTs,
      source: "EMBER_MONTHLY",
      version: VERSION,
      source_url: sourceUrl,
      total_generation_twh: v,
    });
  }
  return out;
}

export const adapterEmberMonthly: HfAdapter = {
  name: "Ember monthly electricity",
  source: "EMBER_MONTHLY",
  run: async (): Promise<HfAdapterResult> => {
    let text = "";
    try {
      const res = await fetch(EMBER_MONTHLY_CSV, {
        headers: { "User-Agent": "FuturosIngest/1.0 (https://futuros.xyz)" },
        signal: AbortSignal.timeout(180_000),
      });
      if (!res.ok) {
        console.warn(`  [ember-monthly] ${res.status} — skipped`);
        return { source: "EMBER_MONTHLY", observations: [], coverage_iso3: [] };
      }
      text = await res.text();
    } catch (e) {
      console.warn(`  [ember-monthly] dead: ${(e as Error).message}`);
      return { source: "EMBER_MONTHLY", observations: [], coverage_iso3: [] };
    }
    const availableTs = new Date().toISOString();
    const observations = parseEmberMonthlyCsv(text, EMBER_MONTHLY_CSV, availableTs);
    const coverage = [...new Set(observations.map((o) => o.iso3))].sort();
    console.log(`  [ember-monthly] ${observations.length} month-cells across ${coverage.join(",") || "none"} (raw CSV discarded)`);
    return { source: "EMBER_MONTHLY", observations, coverage_iso3: coverage };
  },
};
