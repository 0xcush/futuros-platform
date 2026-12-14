/**
 * OWID grapher depth — severe food insecurity (FAO via OWID).
 *
 * The wired `adapterOWIDGrapher` already carries undernourishment prevalence
 * but not severe food insecurity. Same CSV shape (Entity/Code/Year/value),
 * same `OWID` source key — drop-in so adapters.ts stays untouched.
 *
 * Live 2026-08-24: BRA 3.4% / MEX 2.9% (2023); 20/25 LAC geos with ≥2 years.
 */
import {
  ISO3_COUNTRIES,
  type Adapter,
  type IndicatorData,
  type SeriesPoint,
  fetchText,
  parseCsv,
  toSeries,
} from "../../lib";

const THIS_YEAR = new Date().getFullYear();
const isOurs = (iso3: string) => (ISO3_COUNTRIES as readonly string[]).includes(iso3);

const SLUG = "share-of-population-with-severe-food-insecurity";

export const adapterOwidFoodInsecurity: Adapter = {
  name: "owid-food-insecurity",
  run: async () => {
    const csv = await fetchText(
      `https://ourworldindata.org/grapher/${SLUG}.csv?csvType=full&useColumnShortNames=true`,
    );
    if (!csv) {
      console.warn("  [owid-food] fetch failed");
      return [];
    }
    const rows = parseCsv(csv);
    if (!rows.length) return [];
    const valueKey = Object.keys(rows[0])[3];
    if (!valueKey) return [];

    const raw = new Map<string, Array<{ year: number; value: number | null }>>();
    for (const r of rows) {
      const iso = String(r.code ?? r.Code ?? "").toUpperCase();
      if (!isOurs(iso)) continue;
      const year = parseInt(String(r.year ?? r.Year), 10);
      if (!Number.isFinite(year) || year < 2000 || year > THIS_YEAR) continue;
      const cell = r[valueKey];
      const value = cell === "" || cell == null ? null : Number(cell);
      const arr = raw.get(iso) ?? [];
      arr.push({ year, value });
      raw.set(iso, arr);
    }

    const byCountry = new Map<string, SeriesPoint[]>();
    for (const [iso, arr] of raw) {
      const s = toSeries(arr);
      if (s.length >= 2) byCountry.set(iso, s);
    }
    if (byCountry.size < 8) {
      console.warn(`  [owid-food] only ${byCountry.size} countries — skipped`);
      return [];
    }

    const out: IndicatorData[] = [
      {
        spec: {
          id: "owid_severe_food_insecurity",
          label_es: "Prevalencia de inseguridad alimentaria severa",
          label_en: "Prevalence of severe food insecurity",
          unit: "%",
          good_direction: "down",
          pillars: ["cohesion-social-inclusion", "salud"],
          source_key: "OWID",
          source_name: "Our World in Data · FAO",
          citation_prefix: "owid-severe-food-insecur",
          source_url: (iso3) =>
            `https://ourworldindata.org/grapher/${SLUG}?country=~${iso3}`,
        },
        byCountry,
      },
    ];
    console.log(`  [owid-food] ${byCountry.size}/25 countries`);
    return out;
  },
};
