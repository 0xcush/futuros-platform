/**
 * CIVICUS Monitor — civic-space score, all 25 Futuros geos.
 *
 * The Monitor is the only machine surface that publishes a comparable
 * civic-space rating for every country in the coverage set. The existing
 * civic-pulse layer is GDELT (directional, not an official rating). This
 * adapter takes the numeric `ratings[].score` series, keeping the latest
 * `created_at` when a calendar year has several revisions.
 *
 * Access (keyless, verified live 2026-08-22):
 *   https://monitor.civicus.org/api/countries/ → 200, 199 countries, all 25
 *   LAC names present. Country pages: /country/{slug}/ (200).
 *
 * The score is CIVICUS's own 0–100 scale (higher = more open). Status labels
 * (Open / Narrowed / Obstructed / Repressed / Closed) stay on the cited page;
 * Futuros does not invent a second encoding of them.
 */
import {
  ISO3_COUNTRIES, type Adapter, type IndicatorData, type IndicatorSpec, type SeriesPoint,
  fetchJson, toSeries,
} from "../../lib";

/** Exact Monitor English names → ISO3. All 25 verified present 2026-08-22. */
export const CIVICUS_NAME_TO_ISO3: Record<string, string> = {
  Argentina: "ARG",
  Belize: "BLZ",
  Bolivia: "BOL",
  Brazil: "BRA",
  Chile: "CHL",
  Colombia: "COL",
  "Costa Rica": "CRI",
  Cuba: "CUB",
  "Dominican Republic": "DOM",
  Ecuador: "ECU",
  Guatemala: "GTM",
  Guyana: "GUY",
  Honduras: "HND",
  Haiti: "HTI",
  Jamaica: "JAM",
  Mexico: "MEX",
  Nicaragua: "NIC",
  Panama: "PAN",
  Peru: "PER",
  Paraguay: "PRY",
  "El Salvador": "SLV",
  Suriname: "SUR",
  "Trinidad and Tobago": "TTO",
  Uruguay: "URY",
  Venezuela: "VEN",
};

export function civicusSlug(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export function civicusCountryUrl(iso3: string): string {
  const name = Object.keys(CIVICUS_NAME_TO_ISO3).find((n) => CIVICUS_NAME_TO_ISO3[n] === iso3);
  return name
    ? `https://monitor.civicus.org/country/${civicusSlug(name)}/`
    : "https://monitor.civicus.org/";
}

interface Rating {
  score?: number | string;
  rating?: string;
  created_at?: string;
}

interface CountryRow {
  name?: string;
  status?: string;
  current_score?: number | string;
  ratings?: Rating[];
}

export const adapterCivicus: Adapter = {
  name: "CIVICUS Monitor civic space",
  run: async () => {
    const rows = await fetchJson<CountryRow[]>(
      "https://monitor.civicus.org/api/countries/",
      { timeoutMs: 45_000 },
    );
    if (!Array.isArray(rows) || !rows.length) {
      console.warn("  [civicus] API returned no rows");
      return [];
    }

    const ours = new Set<string>(ISO3_COUNTRIES as readonly string[]);
    const byCountry = new Map<string, SeriesPoint[]>();
    for (const row of rows) {
      const iso = CIVICUS_NAME_TO_ISO3[String(row.name ?? "")];
      if (!iso || !ours.has(iso)) continue;
      const byYear = new Map<number, { value: number; date: string }>();
      for (const r of row.ratings ?? []) {
        const date = String(r.created_at ?? "");
        const year = Number(date.slice(0, 4));
        const value = Number(r.score);
        if (!Number.isFinite(year) || !Number.isFinite(value) || year < 2000) continue;
        const prev = byYear.get(year);
        if (!prev || date > prev.date) byYear.set(year, { value, date });
      }
      const series = toSeries([...byYear].map(([year, p]) => ({ year, value: p.value })));
      if (series.length >= 2) byCountry.set(iso, series);
    }

    if (byCountry.size < 8) {
      console.warn(`  [civicus] only ${byCountry.size} countries — skipped`);
      return [];
    }

    const spec: IndicatorSpec = {
      id: "civicus_monitor_score",
      label_es: "Espacio cívico (CIVICUS Monitor)",
      label_en: "Civic space (CIVICUS Monitor)",
      unit: "índice 0–100",
      good_direction: "up",
      pillars: ["gobernanza-democratica", "cohesion-social-inclusion"],
      source_key: "CIVICUS",
      source_name: "CIVICUS Monitor",
      citation_prefix: "civicus-score",
      source_url: (iso3) => civicusCountryUrl(iso3),
    };
    return [{ spec, byCountry }];
  },
};
