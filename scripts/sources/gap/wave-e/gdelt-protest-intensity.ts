/**
 * GDELT Global Protest Intensity — annual country series.
 *
 * 1979–2019: published CSV from GDELT's own analysis
 * (https://blog.gdeltproject.org/mapping-global-protest-trends-1979-2019-through-one-billion-news-articles/).
 * PercProtest = share of a country's GDELT-coded events that are CAMEO root 14
 * (protest), ×100.
 *
 * 2020+: same formula from GDELT 1.0 daily `events/YYYYMMDD.export.CSV.zip`
 * (NumArticles), baked by `scripts/bake-gdelt-protest-annual.ts` (merge-by-year
 * into `data/gdelt-protest-intensity-2020-2024.json`; years with <330 daily zips
 * are not published). 2019 validation vs the published CSV: RMSE ≈ 0.22 abs
 * points (MEX Δ≈0.014). Not identical to BigQuery `gdelt-bq.full.events` (blog
 * method) — disclosed splice, not invented.
 *
 * Complements the short-window civic pulse (`gdelt-events.ts`).
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  type Adapter,
  type IndicatorData,
  type SeriesPoint,
  ISO3_COUNTRIES,
  toSeries,
} from "../../lib";

const CSV_URL =
  "https://data.gdeltproject.org/blog/2019-global-protest-intensity/1979-2019-GlobalProtestIntensity-ByCountryYear.csv";
const BLOG_URL =
  "https://blog.gdeltproject.org/mapping-global-protest-trends-1979-2019-through-one-billion-news-articles/";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const EXT_PATH = path.join(HERE, "data/gdelt-protest-intensity-2020-2024.json");

const NAME_TO_ISO3: Record<string, string> = {
  Argentina: "ARG",
  "The Bahamas": "BHS",
  Bahamas: "BHS",
  Barbados: "BRB",
  Belize: "BLZ",
  Bolivia: "BOL",
  Brazil: "BRA",
  Chile: "CHL",
  Colombia: "COL",
  "Costa Rica": "CRI",
  Cuba: "CUB",
  "Dominican Republic": "DOM",
  Ecuador: "ECU",
  "El Salvador": "SLV",
  Guatemala: "GTM",
  Guyana: "GUY",
  Haiti: "HTI",
  Honduras: "HND",
  Jamaica: "JAM",
  Mexico: "MEX",
  Nicaragua: "NIC",
  Panama: "PAN",
  Paraguay: "PRY",
  Peru: "PER",
  Suriname: "SUR",
  "Trinidad and Tobago": "TTO",
  Uruguay: "URY",
  Venezuela: "VEN",
};

interface ExtFile {
  scores: Record<string, Record<string, number>>;
  method?: string;
  retrieved_at?: string;
}

export const adapterGdeltProtestIntensity: Adapter = {
  name: "GDELT · Global Protest Intensity (1979–2025)",
  run: async () => {
    let text: string;
    try {
      const r = await fetch(CSV_URL, {
        headers: { "User-Agent": "Futuros/1.0 (research; +https://futuros.xyz)" },
        signal: AbortSignal.timeout(90_000),
      });
      if (!r.ok) {
        console.warn(`  [gdelt-protest] HTTP ${r.status}`);
        return [];
      }
      text = await r.text();
    } catch (e) {
      console.warn(`  [gdelt-protest] fetch failed: ${e}`);
      return [];
    }

    const lines = text.trim().split(/\r?\n/);
    if (lines.length < 3) {
      console.warn("  [gdelt-protest] empty CSV");
      return [];
    }
    const buckets = new Map<string, Array<{ year: number; value: number }>>();
    for (const line of lines.slice(1)) {
      const [yearS, name, percS] = line.split(",");
      const iso = NAME_TO_ISO3[String(name ?? "").trim()];
      if (!iso || !(ISO3_COUNTRIES as readonly string[]).includes(iso)) continue;
      const year = parseInt(yearS!, 10);
      const value = parseFloat(percS!);
      if (!Number.isFinite(year) || !Number.isFinite(value)) continue;
      let arr = buckets.get(iso);
      if (!arr) {
        arr = [];
        buckets.set(iso, arr);
      }
      arr.push({ year, value });
    }

    let extYears = 0;
    if (existsSync(EXT_PATH)) {
      const ext = JSON.parse(readFileSync(EXT_PATH, "utf8")) as ExtFile;
      for (const [iso, byYear] of Object.entries(ext.scores ?? {})) {
        if (!(ISO3_COUNTRIES as readonly string[]).includes(iso as never)) continue;
        let arr = buckets.get(iso);
        if (!arr) {
          arr = [];
          buckets.set(iso, arr);
        }
        const have = new Set(arr.map((p) => p.year));
        for (const [y, value] of Object.entries(byYear)) {
          const year = parseInt(y, 10);
          if (!Number.isFinite(year) || !Number.isFinite(value) || have.has(year)) continue;
          arr.push({ year, value });
          extYears++;
        }
      }
    }

    const byCountry = new Map<string, SeriesPoint[]>();
    for (const [iso, pts] of buckets) {
      const series = toSeries(pts);
      if (series.length >= 2) byCountry.set(iso, series);
    }
    if (byCountry.size === 0) {
      console.warn("  [gdelt-protest] no geos");
      return [];
    }
    const last = Math.max(
      ...[...byCountry.values()].flatMap((s) => s.map((p) => p.year)),
    );
    console.log(
      `  [gdelt-protest] ${byCountry.size} geos · PercProtest through ${last}` +
        (extYears ? ` (+${extYears} post-2019 pts)` : ""),
    );
    const out: IndicatorData = {
      spec: {
        id: "gdelt_protest_intensity",
        label_es: "Intensidad de protesta GDELT (% eventos CAMEO 14)",
        label_en: "GDELT protest intensity (% of events CAMEO 14)",
        unit: "% eventos",
        good_direction: "neutral",
        pillars: ["gobernanza-democratica", "seguridad"],
        source_key: "GDELT",
        source_name:
          last > 2019
            ? "GDELT Project · Protest Intensity (1979–2019 published CSV + 2020+ daily census)"
            : "GDELT Project · Global Protest Intensity (1979–2019)",
        citation_prefix: "gdelt-protest-intensity",
        source_url: () =>
          last > 2019
            ? BLOG_URL
            : CSV_URL,
      },
      byCountry,
    };
    return [out];
  },
};
