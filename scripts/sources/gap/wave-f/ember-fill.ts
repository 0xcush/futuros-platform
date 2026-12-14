/**
 * Ember Yearly Electricity — fill tuples the original adapter left out.
 *
 * Already wired (adapters.ts): renewables % generation, wind+solar %
 * generation, demand per capita. This module adds the fossil / coal / hydro
 * generation shares and the renewables / wind+solar capacity levels from the
 * same GCS CSV, same (Category, Subcategory, Variable, Unit) contract.
 *
 * Ember 2025 yearly release: Coal and Hydro % live under Subcategory
 * `Fuel` (not `Aggregate fuel`); capacity Category is `Capacity` (not
 * `Electricity capacity`). Fossil % stays under Aggregate fuel.
 *
 * Access (keyless, verified live 2026-08-22):
 *   https://storage.googleapis.com/emb-prod-bkt-publicdata/public-downloads/yearly_full_release_long_format.csv
 *
 * Citations: per-country Ember record via scripts/sources/gap/ember-links.ts (strictly more specific than the yearly
 * dataset landing that is `url_root`). The registry already has a
 * `url_template` for EMBER; the adapter URL is the fallback.
 */
import {
  type Adapter, type IndicatorData, type IndicatorSpec, type SeriesPoint,
  fetchBuffer, parseCsv, toSeries,
} from "../../lib";
import { emberCountryUrl, emberDatasetFor } from "../ember-links";

const ISO3 = new Set([
  "ARG", "BLZ", "BOL", "BRA", "CHL", "COL", "CRI", "CUB", "DOM", "ECU",
  "GTM", "GUY", "HND", "HTI", "JAM", "MEX", "NIC", "PAN", "PER", "PRY",
  "SLV", "SUR", "TTO", "URY", "VEN",
]);

const FILLS: Array<{
  category: string; subcategory: string; variable: string; unit: string;
  spec: Omit<IndicatorSpec, "source_url">;
}> = [
  {
    category: "Electricity generation", subcategory: "Aggregate fuel",
    variable: "Fossil", unit: "%",
    spec: {
      id: "ember_fossil_pct_generation",
      label_es: "Fósiles (% de la generación eléctrica)",
      label_en: "Fossil fuels (% of electricity generation)", unit: "%",
      good_direction: "down", pillars: ["medio-ambiente-clima", "infraestructura"],
      source_key: "EMBER", source_name: "Ember · Yearly Electricity Data",
      citation_prefix: "ember-fossil-pct",
    },
  },
  {
    // Coal / Hydro are Fuel cuts, not Aggregate fuel (Fossil / Renewables /
    // Wind and Solar). Ember 2025 release dropped the old "Electricity
    // capacity" category name — capacity is now just "Capacity".
    category: "Electricity generation", subcategory: "Fuel",
    variable: "Coal", unit: "%",
    spec: {
      id: "ember_coal_pct_generation",
      label_es: "Carbón (% de la generación eléctrica)",
      label_en: "Coal (% of electricity generation)", unit: "%",
      good_direction: "down", pillars: ["medio-ambiente-clima"],
      source_key: "EMBER", source_name: "Ember · Yearly Electricity Data",
      citation_prefix: "ember-coal-pct",
    },
  },
  {
    category: "Electricity generation", subcategory: "Fuel",
    variable: "Hydro", unit: "%",
    spec: {
      id: "ember_hydro_pct_generation",
      label_es: "Hidroeléctrica (% de la generación eléctrica)",
      label_en: "Hydro (% of electricity generation)", unit: "%",
      good_direction: "neutral", pillars: ["medio-ambiente-clima", "infraestructura"],
      source_key: "EMBER", source_name: "Ember · Yearly Electricity Data",
      citation_prefix: "ember-hydro-pct",
    },
  },
  {
    category: "Capacity", subcategory: "Aggregate fuel",
    variable: "Renewables", unit: "GW",
    spec: {
      id: "ember_renewables_capacity_gw",
      label_es: "Capacidad renovable instalada",
      label_en: "Installed renewable capacity", unit: "GW",
      good_direction: "up", pillars: ["medio-ambiente-clima", "infraestructura"],
      source_key: "EMBER", source_name: "Ember · Yearly Electricity Data",
      citation_prefix: "ember-re-capacity-gw",
    },
  },
  {
    category: "Capacity", subcategory: "Aggregate fuel",
    variable: "Wind and Solar", unit: "GW",
    spec: {
      id: "ember_wind_solar_capacity_gw",
      label_es: "Capacidad eólica y solar instalada",
      label_en: "Installed wind and solar capacity", unit: "GW",
      good_direction: "up", pillars: ["medio-ambiente-clima", "infraestructura"],
      source_key: "EMBER", source_name: "Ember · Yearly Electricity Data",
      citation_prefix: "ember-ws-capacity-gw",
    },
  },
];

// Country page where Ember has one, else the explorer filtered to the country
// (most country-page slugs 301 to /page-not-found/). Shared with the registry.
function countryUrl(iso3: string, prefix: string): string {
  return emberCountryUrl(iso3, emberDatasetFor(prefix));
}

export const adapterEmberFill: Adapter = {
  name: "Ember electricity fill",
  run: async () => {
    const buf = await fetchBuffer(
      "https://storage.googleapis.com/emb-prod-bkt-publicdata/public-downloads/yearly_full_release_long_format.csv",
      { timeoutMs: 120_000 },
    );
    if (!buf) return [];
    const rows = parseCsv(Buffer.from(buf).toString("utf8"));
    const out: IndicatorData[] = [];
    for (const ind of FILLS) {
      const raw = new Map<string, Array<{ year: number; value: number | null }>>();
      for (const r of rows) {
        if ((r["Area type"] || "").trim() !== "Country or economy") continue;
        if ((r.Category || "").trim() !== ind.category) continue;
        if ((r.Subcategory || "").trim() !== ind.subcategory) continue;
        if ((r.Variable || "").trim() !== ind.variable) continue;
        if ((r.Unit || "").trim() !== ind.unit) continue;
        const iso = (r["ISO 3 code"] || "").trim().toUpperCase();
        if (!ISO3.has(iso)) continue;
        const sc = r.Value;
        if (sc === undefined || sc === "" || sc === "NA") continue;
        const v = Number(sc);
        const year = parseInt(r.Year, 10);
        if (!Number.isFinite(v) || !Number.isFinite(year)) continue;
        const a = raw.get(iso) ?? [];
        a.push({ year, value: v });
        raw.set(iso, a);
      }
      const byCountry = new Map<string, SeriesPoint[]>();
      for (const [iso, pts] of raw) {
        const s = toSeries(pts);
        if (s.length >= 2) byCountry.set(iso, s);
      }
      if (byCountry.size < 8) {
        console.warn(`  [ember-fill] ${ind.spec.id}: only ${byCountry.size} countries — skipped`);
        continue;
      }
      out.push({
        spec: { ...ind.spec, source_url: (iso3) => countryUrl(iso3, ind.spec.citation_prefix) },
        byCountry,
      });
    }
    return out;
  },
};
