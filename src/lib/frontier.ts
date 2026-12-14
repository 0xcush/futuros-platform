import type { Lang } from "@/i18n/I18nProvider";
import type { Citation } from "@/types/parameter";

/**
 * frontier.ts — types and pure derivations over the baked frontier corpus
 * (`public/data/frontier-indicators/`), the data layer behind `/frontera`.
 *
 * The corpus is the output of `scripts/bake-frontier-indicators.ts`, which
 * reads values out of parameter-cache together with the citation, deep link and
 * vintage the ingest wrote beside each one. Three rules travel with it and are
 * enforced here, in the renderer, as well as in `check-frontier-provenance.ts`:
 *
 *   1. A fetch failure is NEVER a zero. `status: "no-source"` carries
 *      `value: null` and no citation: nothing at all was retrieved. It must
 *      never be drawn as a 0, averaged into anything, or counted as evidence.
 *   2. A zero the source itself reports IS a value. `status: "sourced-zero"`
 *      carries `value: 0` and a real citation. The 25 fetched zeros on frontier
 *      AI data centres are the single most quotable finding in the corpus, so
 *      they get their own visual state rather than being greyed out with the
 *      absences.
 *   3. Nothing on this page is computed from the values. Every figure rendered
 *      is a number that came out of a payload. The only arithmetic in this file
 *      counts COUNTRIES BY STATUS (a fact about the corpus, not a measurement),
 *      never sums or averages of what the sources reported.
 */

export type FrontierStatus = "sourced" | "sourced-zero" | "no-source";

export interface FrontierIndicator {
  id: string;
  domain: string;
  label_es: string;
  label_en?: string;
  label_pt?: string;
  /** ES unit; `unit_en` / `unit_pt` are the siblings. Base field is unsuffixed. */
  unit: string;
  unit_en?: string;
  unit_pt?: string;
  /** null ⇔ status "no-source". A zero the source reports is `0`. */
  value: number | null;
  value_display: string | null;
  value_display_en?: string | null;
  status: FrontierStatus;
  as_of: string | null;
  provenance: string | null;
  trend_12mo?: string;
  source_key: string;
  source_name: string;
  source_url: string | null;
  /** null ⇔ status "no-source". Every value carries one. */
  citation_id: string | null;
}

export interface FrontierDomain {
  id: string;
  label_es: string;
  label_en?: string;
  label_pt?: string;
  note_es: string;
  note_en?: string;
  note_pt?: string;
  indicators: number;
  sourced: number;
  sourced_zero: number;
  no_source: number;
  /** Index-level only: how many of the 25 countries carry ≥1 value here. */
  countries_with_value?: number;
}

export interface FrontierSource {
  key: string;
  name: string;
  license: string;
  deep_link: string;
  counts_es: string;
  counts_en?: string;
  counts_pt?: string;
}

export interface FrontierRetired {
  id: string;
  verdict: string;
  reason_es: string;
  reason_en?: string;
  reason_pt?: string;
  replaced_by: string[];
}

export interface FrontierSummary {
  indicators: number;
  sourced: number;
  sourced_zero: number;
  no_source: number;
}

export interface FrontierCountryRank {
  iso3: string;
  name_es: string;
  indicators: number;
  sourced: number;
  sourced_zero: number;
  no_source: number;
  /** domain id → indicators that carry a value (sourced + sourced-zero). */
  by_domain: Record<string, number>;
}

export interface FrontierCountryFile {
  schema_version: number;
  iso3: string;
  iso2: string;
  name_es: string;
  generated_at: string;
  summary: FrontierSummary;
  domains: FrontierDomain[];
  indicators: FrontierIndicator[];
  sources: FrontierSource[];
  citations: Citation[];
}

export interface FrontierIndex {
  schema_version: number;
  generated_at: string;
  countries: number;
  indicators_per_country: number;
  ranking_means_es: string;
  ranking_means_en?: string;
  ranking_means_pt?: string;
  domains: FrontierDomain[];
  regional: {
    geography: string;
    summary: FrontierSummary;
    indicators: FrontierIndicator[];
    citations: Citation[];
  };
  countries_by_sourced_values_desc: FrontierCountryRank[];
  sources: FrontierSource[];
  retired: FrontierRetired[];
}

/* ─────────────────────────────────────────────────────────── formatting ─── */

/**
 * UI language → BCP-47 locale for every figure on the frontier surfaces.
 *
 * Explicit three-way map: a pinned "es" would give EN readers "1.234", and
 * "es-419" is byte-identical to en-US (wrong for pt-BR, which groups like
 * Spanish). The ES entry is "es-AR", not "es", and that is deliberate: CLDR
 * gives plain "es" minimumGroupingDigits=2, so 1428.3 formats as "1428,3" with
 * no thousands separator. `bake-frontier-indicators.ts` formats its own display
 * strings with "es-AR" for exactly that reason, and the number a reader sees
 * here has to be the same string the corpus baked — `frontier.test.ts` asserts
 * that on all ~1.9k values.
 */
export const FRONTIER_LOCALE: Record<Lang, string> = { es: "es-AR", en: "en-US", pt: "pt-BR" };

/** ES unit is the unsuffixed `unit` field, so pickSuffixed() cannot read it. */
export function frontierUnit(ind: FrontierIndicator, lang: Lang): string {
  if (lang === "en") return ind.unit_en || ind.unit;
  if (lang === "pt") return ind.unit_pt || ind.unit;
  return ind.unit;
}

/**
 * How many decimals the bake decided this figure carries, read back off the ES
 * display string (which groups with "." and decimals with ","). Reading the
 * bake's own choice keeps PT — for which the bake writes no display string —
 * rounded exactly like ES and EN instead of inventing a new precision.
 */
function bakedFractionDigits(display: string | null | undefined): number {
  if (!display) return 0;
  const m = /\d,(\d+)/.exec(display);
  return m ? m[1].length : 0;
}

/** The number alone, grouped for `lang`, at the bake's own precision. */
export function frontierNumber(ind: FrontierIndicator, lang: Lang): string {
  if (ind.value === null) return "";
  const d = bakedFractionDigits(ind.value_display);
  return ind.value.toLocaleString(FRONTIER_LOCALE[lang], {
    minimumFractionDigits: d,
    maximumFractionDigits: d,
  });
}

/** Number + unit, e.g. "1.884 MWe" / "1,884 MWe". Empty when there is no value. */
export function frontierDisplay(ind: FrontierIndicator, lang: Lang): string {
  if (ind.value === null) return "";
  const unit = frontierUnit(ind, lang);
  const n = frontierNumber(ind, lang);
  return unit ? `${n} ${unit}` : n;
}

/* ─────────────────────────────────────────────────────────── derivations ─── */

export type FrontierCorpus = Map<string, FrontierCountryFile>;

/** One country's reading of one indicator, for the per-indicator country view. */
export interface CountryReading {
  iso3: string;
  ind: FrontierIndicator;
}

/**
 * Every country's row for one indicator id, ordered value-desc, then the
 * fetched zeros, then the absences. Countries the corpus has not loaded yet are
 * simply absent — a missing file is not a missing value and never a zero.
 */
export function readingsFor(
  corpus: FrontierCorpus,
  indicatorId: string,
  lang: Lang,
  nameOf: (iso3: string, lang: Lang) => string,
): CountryReading[] {
  const rows: CountryReading[] = [];
  corpus.forEach((file) => {
    const ind = file.indicators.find((i) => i.id === indicatorId);
    if (ind) rows.push({ iso3: file.iso3, ind });
  });
  return rows.sort((a, b) => {
    const rank = (r: CountryReading) => (r.ind.status === "no-source" ? 2 : r.ind.value ? 0 : 1);
    if (rank(a) !== rank(b)) return rank(a) - rank(b);
    if (rank(a) === 0) return (b.ind.value ?? 0) - (a.ind.value ?? 0);
    return nameOf(a.iso3, lang).localeCompare(nameOf(b.iso3, lang), FRONTIER_LOCALE[lang]);
  });
}

/** Countries-by-status for one indicator. Counts of rows, never of values. */
export interface StatusTally {
  withValue: number;
  nonZero: number;
  zero: number;
  noSource: number;
}

export function tally(readings: CountryReading[]): StatusTally {
  let nonZero = 0;
  let zero = 0;
  let noSource = 0;
  for (const r of readings) {
    if (r.ind.status === "no-source") noSource += 1;
    else if (r.ind.value) nonZero += 1;
    else zero += 1;
  }
  return { withValue: nonZero + zero, nonZero, zero, noSource };
}

/**
 * The absence board: indicators where the sources answered, and the answer was
 * mostly zero. `zero` is the count of countries whose source reported 0 — a
 * measured absence — and `holders` names the countries that did report
 * something, so "nobody has one" and "three countries have one" are told apart
 * on the card itself.
 *
 * Only indicators with at least `minZeros` fetched zeros qualify, so a single
 * country's zero never gets framed as a regional finding. Nothing here is
 * computed from the VALUES; the sort key is how many countries reported zero.
 */
export interface AbsenceFinding {
  id: string;
  domain: string;
  sample: FrontierIndicator;
  zero: number;
  withValue: number;
  holders: CountryReading[];
}

export function absenceFindings(
  corpus: FrontierCorpus,
  lang: Lang,
  nameOf: (iso3: string, lang: Lang) => string,
  minZeros = 15,
): AbsenceFinding[] {
  if (corpus.size === 0) return [];
  const ids = new Set<string>();
  corpus.forEach((f) => f.indicators.forEach((i) => ids.add(i.id)));

  const out: AbsenceFinding[] = [];
  for (const id of ids) {
    const readings = readingsFor(corpus, id, lang, nameOf);
    const t = tally(readings);
    if (t.zero < minZeros) continue;
    const sample = readings.find((r) => r.ind.status !== "no-source")?.ind;
    if (!sample) continue;
    out.push({
      id,
      domain: sample.domain,
      sample,
      zero: t.zero,
      withValue: t.withValue,
      holders: readings.filter((r) => r.ind.value),
    });
  }
  // Most-absent first; among equals, the emptier finding (fewer holders) leads.
  // The id tiebreak keeps the board stable across reloads and locales, so the
  // page does not reshuffle its headline findings between two identical bakes.
  return out.sort(
    (a, b) => b.zero - a.zero || a.holders.length - b.holders.length || a.id.localeCompare(b.id),
  );
}

/** Corpus-wide status totals, summed from the per-country summaries in the index. */
export function corpusTotals(index: FrontierIndex): FrontierSummary {
  return index.countries_by_sourced_values_desc.reduce<FrontierSummary>(
    (acc, c) => ({
      indicators: acc.indicators + c.indicators,
      sourced: acc.sourced + c.sourced,
      sourced_zero: acc.sourced_zero + c.sourced_zero,
      no_source: acc.no_source + c.no_source,
    }),
    { indicators: 0, sourced: 0, sourced_zero: 0, no_source: 0 },
  );
}

/** Any one loaded country file — the corpus is homogeneous in indicator set. */
export function firstFile(corpus: FrontierCorpus): FrontierCountryFile | undefined {
  for (const f of corpus.values()) return f;
  return undefined;
}

/** source_key → the specific dataset URL the bake recorded for it. */
export function sourceUrlMap(index: FrontierIndex, corpus: FrontierCorpus): Map<string, string> {
  const m = new Map<string, string>();
  const take = (rows: FrontierIndicator[]) => {
    for (const i of rows) if (i.source_url && !m.has(i.source_key)) m.set(i.source_key, i.source_url);
  };
  take(index.regional.indicators);
  corpus.forEach((f) => take(f.indicators));
  return m;
}
