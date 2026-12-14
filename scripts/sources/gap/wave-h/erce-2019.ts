/**
 * UNESCO LLECE · ERCE 2019 / TERCE 2013 learning results, via the UIS Data API.
 *
 * What it adds: the ONLY regional, comparable learning-outcome measurement for
 * Latin America (SDG 4.1.1b, share of grade-6 students at or above the minimum
 * proficiency level). The closest wired indicators (edstats_learning_poverty,
 * hd_hci_hlos) are World Bank composites derived partly from these scores, not
 * the LLECE proficiency rates themselves.
 *
 * Access (keyless, verified live 2026-09-30, UIS release of Feb 2026):
 *   GET https://api.uis.unesco.org/api/public/data/indicators
 *       ?indicator=READ.PRIMARY&indicator=MATH.PRIMARY
 *       &indicator=READ.PRIMARY.LOWSES&indicator=MATH.PRIMARY.LOWSES
 *       &geoUnit=<ISO3>&geoUnit=...&start=2000&footnotes=true
 *   -> 134 records for the 25 Futuros geos. Fixture: fixtures/erce-2019.json.
 *
 * Honesty filters (applied in `erceSeriesFromUisRecords`, all tested):
 *   1. LLECE only. The source footnote must name the Laboratorio Latinoamericano
 *      (LLECE). Trinidad and Tobago's READ.PRIMARY is PIRLS grade 4 and Belize's
 *      2001 value is PIRLS too; both are a different test and grade, dropped.
 *   2. No "Nota aclaratoria". Bolivia's 2017 value is a national diagnostic run
 *      with TERCE instruments that its own UIS footnote says is "no estrictamente
 *      comparable"; dropped rather than shown next to comparable figures.
 *   3. 2013 onward only. SERCE 2006 sits on a different proficiency-level cut
 *      (every country falls 10-35 points 2006 -> 2013, e.g. URY math 72.7 -> 37.5),
 *      which is a method break, not a learning collapse. TERCE 2013 and ERCE 2019
 *      are reported by LLECE on a comparable scale, so the series is 2013, 2019.
 *   4. Values outside [0, 100] or non-finite are dropped. Nothing is imputed.
 *
 * `minPoints: 1`: this is a per-edition assessment. Cuba and El Salvador sat
 * ERCE 2019 but not TERCE 2013; Chile has TERCE 2013 only in UIS (no 2019 value
 * published there). A single real edition is shown as such. The socioeconomic
 * disaggregations (.LOWSES = poorest quintile) exist for 2019 only.
 *
 * Vintage: the newest edition is 2019 (the next ERCE results are expected
 * ~2026-2027 [ASSUMPTION]). Every figure here is older than the two-year rule,
 * so check-vintage's RATCHET must be re-measured when this lands (the source's
 * own frontier, the same justification as EdStats learning poverty 2019).
 */
import {
  ISO3_COUNTRIES, type Adapter, type IndicatorData, type IndicatorSpec, type SeriesPoint,
  fetchJson, toSeries,
} from "../../lib";

export interface UisFootnote { type?: string; subtype?: string; value?: string }
export interface UisErceRecord {
  indicatorId?: string;
  geoUnit?: string;
  year?: number;
  value?: number | null;
  footnotes?: UisFootnote[] | null;
}

/** First comparable edition (TERCE 2013). SERCE 2006 is a different level cut. */
export const ERCE_FIRST_YEAR = 2013;
const COVERAGE_FLOOR = 8;
const MIN_POINTS = 1;

export interface ErcePick {
  code: string;
  id: string;
  label_es: string;
  label_en: string;
  citation_prefix: string;
  pillars: string[];
}

export const ERCE_PICKS: ErcePick[] = [
  {
    code: "READ.PRIMARY",
    id: "uis_erce_read_primary_mpl",
    label_es: "Estudiantes de 6º grado con nivel mínimo de competencia en lectura (LLECE ERCE/TERCE, ODS 4.1.1b)",
    label_en: "Grade-6 students at or above minimum proficiency in reading (LLECE ERCE/TERCE, SDG 4.1.1b)",
    citation_prefix: "uis-erce-readmpl",
    pillars: ["educacion"],
  },
  {
    code: "MATH.PRIMARY",
    id: "uis_erce_math_primary_mpl",
    label_es: "Estudiantes de 6º grado con nivel mínimo de competencia en matemáticas (LLECE ERCE/TERCE, ODS 4.1.1b)",
    label_en: "Grade-6 students at or above minimum proficiency in mathematics (LLECE ERCE/TERCE, SDG 4.1.1b)",
    citation_prefix: "uis-erce-mathmpl",
    pillars: ["educacion"],
  },
  {
    code: "READ.PRIMARY.LOWSES",
    id: "uis_erce_read_primary_lowses",
    label_es: "Lectura 6º grado, nivel mínimo · quintil socioeconómico más pobre (LLECE ERCE)",
    label_en: "Grade-6 reading, minimum proficiency · poorest socioeconomic quintile (LLECE ERCE)",
    citation_prefix: "uis-erce-readlses",
    pillars: ["cohesion-social-inclusion"],
  },
  {
    code: "MATH.PRIMARY.LOWSES",
    id: "uis_erce_math_primary_lowses",
    label_es: "Matemáticas 6º grado, nivel mínimo · quintil socioeconómico más pobre (LLECE ERCE)",
    label_en: "Grade-6 mathematics, minimum proficiency · poorest socioeconomic quintile (LLECE ERCE)",
    citation_prefix: "uis-erce-mathlses",
    pillars: ["cohesion-social-inclusion"],
  },
];

const OURS = new Set<string>(ISO3_COUNTRIES as readonly string[]);

/** Bulk request: every pick x every Futuros geo, one call. */
export function erceBulkUrl(codes: string[] = ERCE_PICKS.map((p) => p.code)): string {
  const ind = codes.map((c) => `indicator=${encodeURIComponent(c)}`).join("&");
  const geo = (ISO3_COUNTRIES as readonly string[]).map((g) => `geoUnit=${g}`).join("&");
  return `https://api.uis.unesco.org/api/public/data/indicators?${ind}&${geo}&start=2000&footnotes=true`;
}

/** Citable per-country record: the UIS API filtered to one indicator + one country. */
export function erceRecordUrl(code: string, iso3: string): string {
  return (
    `https://api.uis.unesco.org/api/public/data/indicators?indicator=${encodeURIComponent(code)}` +
    `&geoUnit=${iso3.toUpperCase()}&start=${ERCE_FIRST_YEAR}&footnotes=true&format=json`
  );
}

function footnoteText(r: UisErceRecord): string {
  return (r.footnotes ?? []).map((f) => String(f?.value ?? "")).join(" ; ");
}

/** True when the record is an LLECE (TERCE/ERCE) value UIS does not flag as non-comparable. */
export function isComparableLlece(r: UisErceRecord): boolean {
  const fn = footnoteText(r);
  if (!/LLECE|Laboratorio Latinoamericano/i.test(fn)) return false;
  if (/Nota aclaratoria|no son estrictamente comparables|not strictly comparable/i.test(fn)) return false;
  return true;
}

/**
 * Pure parser: UIS records -> ascending, null-free series per Futuros ISO3 for
 * ONE indicator code. Applies the four honesty filters above and minPoints.
 */
export function erceSeriesFromUisRecords(
  records: UisErceRecord[],
  code: string,
  minPoints = MIN_POINTS,
): Map<string, SeriesPoint[]> {
  const raw = new Map<string, Map<number, number>>();
  for (const r of records) {
    if (r.indicatorId !== code) continue;
    const iso = String(r.geoUnit ?? "");
    if (!OURS.has(iso)) continue;
    const year = Number(r.year);
    if (!Number.isInteger(year) || year < ERCE_FIRST_YEAR) continue;
    if (r.value == null) continue;
    const value = Number(r.value);
    if (!Number.isFinite(value) || value < 0 || value > 100) continue;
    if (!isComparableLlece(r)) continue;
    const m = raw.get(iso) ?? new Map<number, number>();
    m.set(year, Math.round(value * 10) / 10);
    raw.set(iso, m);
  }
  const out = new Map<string, SeriesPoint[]>();
  for (const [iso, m] of raw) {
    const s = toSeries([...m].map(([year, value]) => ({ year, value })));
    if (s.length >= minPoints) out.set(iso, s);
  }
  return out;
}

/** Records -> IndicatorData[], enforcing the 8-country floor. Pure (no network). */
export function erceIndicatorsFromRecords(records: UisErceRecord[]): IndicatorData[] {
  const out: IndicatorData[] = [];
  for (const p of ERCE_PICKS) {
    const byCountry = erceSeriesFromUisRecords(records, p.code);
    if (byCountry.size < COVERAGE_FLOOR) {
      console.warn(`  [erce-2019] ${p.id}: only ${byCountry.size} countries · skipped`);
      continue;
    }
    const spec: IndicatorSpec = {
      id: p.id,
      label_es: p.label_es,
      label_en: p.label_en,
      unit: "%",
      good_direction: "up",
      pillars: p.pillars,
      source_key: "UIS_ERCE",
      source_name: "UNESCO LLECE · ERCE (vía UNESCO UIS)",
      citation_prefix: p.citation_prefix,
      source_url: (iso3) => erceRecordUrl(p.code, iso3),
      minPoints: MIN_POINTS,
    };
    out.push({ spec, byCountry });
  }
  return out;
}

export const adapterErce2019: Adapter = {
  name: "UNESCO LLECE ERCE 2019 learning results (UIS)",
  run: async () => {
    const json = await fetchJson<{ records?: UisErceRecord[] }>(erceBulkUrl(), {
      retries: 2,
      timeoutMs: 60_000,
    });
    const records = json?.records ?? [];
    if (!records.length) {
      console.warn("  [erce-2019] UIS API returned no records · skipped");
      return [];
    }
    return erceIndicatorsFromRecords(records);
  },
};
