/**
 * UNESCO UIS — higher-education block (tertiary gross enrolment).
 *
 * The wired UIS adapter already carries public education spend, primary
 * out-of-school, GERD % GDP and female researchers. What no wired source
 * carries as a UIS first-party series is the tertiary gross enrolment ratio
 * (GER.5T8) and its sex cuts — the HE input that CEPALSTAT republishes under
 * a different label (indicator 99). Shipping UIS here lets triangulation
 * compare the two without inventing a third number.
 *
 * Access (keyless, verified live 2026-08-22):
 *   api.uis.unesco.org/api/public/data/indicators?indicator=GER.5T8&geography=…
 *   GER.5T8 / GER.5T8.F / GER.5T8.M all return thousands of rows. Other HE
 *   mnemonics tried the same day (EAP.5T8, ENRL.5T8, PTR.5T8, CR.5T8,
 *   XGOVEXP.IMF.5T8, GRAD.5T8.TOT) returned empty — they are not on this API.
 *
 * Citations: the UIS public API record filtered to one country (geoUnit),
 * which is strictly more specific than the databrowser landing.
 */
import {
  ISO3_COUNTRIES, type Adapter, type IndicatorData, type IndicatorSpec, type SeriesPoint,
  fetchJson, toSeries,
} from "../../lib";

const THIS_YEAR = new Date().getFullYear();
const GEO = (ISO3_COUNTRIES as readonly string[]).join("+");

interface UisRec { indicatorId?: string; geoUnit?: string; year?: number; value?: number }

interface Pick {
  code: string;
  id: string;
  label_es: string;
  label_en: string;
  citation_prefix: string;
}

const PICKS: Pick[] = [
  {
    code: "GER.5T8", id: "uis_tertiary_ger",
    label_es: "Tasa bruta de matrícula en educación terciaria (UNESCO UIS)",
    label_en: "Gross enrolment ratio, tertiary education (UNESCO UIS)",
    citation_prefix: "uis-ger-5t8",
  },
  {
    code: "GER.5T8.F", id: "uis_tertiary_ger_female",
    label_es: "Tasa bruta de matrícula terciaria · mujeres (UNESCO UIS)",
    label_en: "Gross enrolment ratio, tertiary, female (UNESCO UIS)",
    citation_prefix: "uis-ger-5t8-f",
  },
  {
    code: "GER.5T8.M", id: "uis_tertiary_ger_male",
    label_es: "Tasa bruta de matrícula terciaria · hombres (UNESCO UIS)",
    label_en: "Gross enrolment ratio, tertiary, male (UNESCO UIS)",
    citation_prefix: "uis-ger-5t8-m",
  },
];

function recordUrl(code: string, iso3: string): string {
  return (
    `https://api.uis.unesco.org/api/public/data/indicators?indicator=${encodeURIComponent(code)}` +
    `&geoUnit=${iso3}&start=2000&end=${THIS_YEAR}&format=json`
  );
}

export const adapterUisHigherEducation: Adapter = {
  name: "UNESCO UIS higher education (GER.5T8)",
  run: async () => {
    const ours = new Set<string>(ISO3_COUNTRIES as readonly string[]);
    const out: IndicatorData[] = [];
    for (const pick of PICKS) {
      const url =
        `https://api.uis.unesco.org/api/public/data/indicators?indicator=${encodeURIComponent(pick.code)}` +
        `&geography=${GEO}&start=2000&end=${THIS_YEAR}&format=json`;
      const json = await fetchJson<{ records?: UisRec[] }>(url, { timeoutMs: 60_000 });
      const recs = json?.records ?? [];
      const raw = new Map<string, Array<{ year: number; value: number | null }>>();
      for (const r of recs) {
        const iso = String(r.geoUnit ?? "");
        if (!ours.has(iso)) continue;
        const year = Number(r.year);
        const value = r.value == null ? null : Number(r.value);
        if (!Number.isFinite(year)) continue;
        const arr = raw.get(iso) ?? [];
        arr.push({ year, value: value != null && Number.isFinite(value) ? value : null });
        raw.set(iso, arr);
      }
      const byCountry = new Map<string, SeriesPoint[]>();
      for (const [iso, arr] of raw) {
        const s = toSeries(arr);
        if (s.length >= 2) byCountry.set(iso, s);
      }
      if (byCountry.size < 8) {
        console.warn(`  [uis-he] ${pick.id}: only ${byCountry.size} countries — skipped`);
        continue;
      }
      const spec: IndicatorSpec = {
        id: pick.id, label_es: pick.label_es, label_en: pick.label_en,
        unit: "%", good_direction: "up",
        pillars: ["educacion", "innovacion-soberania-tecnologica"],
        source_key: "UIS", source_name: "UNESCO · Institute for Statistics",
        citation_prefix: pick.citation_prefix,
        source_url: (iso3) => recordUrl(pick.code, iso3),
      };
      out.push({ spec, byCountry });
    }
    return out;
  },
};
