/**
 * UNESCO UIS — education outcomes depth (completion rates + adult literacy).
 *
 * The wired UIS adapter (`adapterUNESCO` in ../../adapters.ts) carries public
 * education spend (XGDP.FSGOV), primary out-of-school (ROFST.1.CP), GERD %GDP
 * and female researchers; wave-f's uis-he.ts adds tertiary gross enrolment
 * (GER.5T8). None of the wired sources carries a completion RATE (the outcome
 * metric — did the cohort finish the level — as opposed to an enrolment or
 * spending input) or literacy. WHO_HIDR (who-hidr.ts) derives a wealth-quintile
 * GAP for upper-secondary completion from the SDG database mirror
 * (SE_TOT_CPLR_UPPSEC), but never the raw national LEVEL from UIS itself — this
 * module ships the level, which is a different fact, not a duplicate.
 *
 * Access (keyless, verified live 2026-08-24):
 *   GET https://api.uis.unesco.org/api/public/data/indicators?indicator=<CODE>
 *     &geography=<25-geo-list>&start=2000&end=<thisYear>&format=json
 *   Same endpoint the wired adapter and uis-he.ts already use. All three codes
 *   below return 200 with a non-empty `records` array:
 *     CR.2         2,251 global records · 25/25 LAC
 *     CR.3         2,258 global records · 25/25 LAC
 *     LR.AG15T99   5,814 global records · 23/25 LAC
 *   Other completion/out-of-school mnemonics tried the same day that returned
 *   EMPTY on this API (not wired here): PTRHC.1, PTRHC.2 (pupil-teacher ratio),
 *   NER.02 (pre-primary net enrolment), XUNIT.GDPCAP.02.FSGOV (spend per
 *   student) — 0 records for all three.
 *
 * Citation: the UIS public API record filtered to one country (geoUnit) — the
 * SAME url_template resolution the wired UIS source already uses
 * (src/lib/source-registry.ts UIS.url_template derives the SDMX code straight
 * from the citation_prefix, e.g. "uis-cr-2" -> "CR.2"), so this file needs NO
 * source-registry edit: reusing the already-registered UIS key is exact.
 */
import {
  ISO3_COUNTRIES, type Adapter, type IndicatorData, type IndicatorSpec, type SeriesPoint,
  fetchJson, toSeries,
} from "../../lib";

const THIS_YEAR = new Date().getFullYear();
const GEO = (ISO3_COUNTRIES as readonly string[]).join("+");

interface UisRec { geoUnit?: string; year?: number; value?: number }

interface Pick {
  code: string;
  id: string;
  label_es: string;
  label_en: string;
  citation_prefix: string;
}

const PICKS: Pick[] = [
  {
    code: "CR.2", id: "uis_completion_lower_secondary",
    label_es: "Tasa de finalización de la educación secundaria baja (UNESCO UIS)",
    label_en: "Completion rate, lower secondary education, both sexes (%) (UNESCO UIS)",
    citation_prefix: "uis-cr-2",
  },
  {
    code: "CR.3", id: "uis_completion_upper_secondary",
    label_es: "Tasa de finalización de la educación secundaria alta (UNESCO UIS)",
    label_en: "Completion rate, upper secondary education, both sexes (%) (UNESCO UIS)",
    citation_prefix: "uis-cr-3",
  },
  {
    code: "LR.AG15T99", id: "uis_adult_literacy_rate",
    label_es: "Tasa de alfabetización de la población adulta (15+ años, UNESCO UIS)",
    label_en: "Adult literacy rate, population 15+ years, both sexes (%) (UNESCO UIS)",
    citation_prefix: "uis-lr-ag15t99",
  },
];

function recordUrl(code: string, iso3: string): string {
  return (
    `https://api.uis.unesco.org/api/public/data/indicators?indicator=${encodeURIComponent(code)}` +
    `&geoUnit=${iso3}&start=2000&end=${THIS_YEAR}&format=json`
  );
}

export const adapterUisOutcomesDepth: Adapter = {
  name: "UNESCO UIS education outcomes depth (completion rates + literacy)",
  run: async () => {
    const ours = new Set<string>(ISO3_COUNTRIES as readonly string[]);
    const out: IndicatorData[] = [];
    for (const p of PICKS) {
      const url =
        `https://api.uis.unesco.org/api/public/data/indicators?indicator=${encodeURIComponent(p.code)}` +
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
        console.warn(`  [uis-outcomes-depth] ${p.id}: only ${byCountry.size} countries — skipped`);
        continue;
      }
      const spec: IndicatorSpec = {
        id: p.id, label_es: p.label_es, label_en: p.label_en,
        unit: "%", good_direction: "up",
        pillars: ["educacion"],
        source_key: "UIS", source_name: "UNESCO · Institute for Statistics",
        citation_prefix: p.citation_prefix,
        source_url: (iso3) => recordUrl(p.code, iso3),
      };
      out.push({ spec, byCountry });
    }
    return out;
  },
};
