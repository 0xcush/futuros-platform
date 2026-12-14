/**
 * lapop-americasbarometer.ts · LAPOP AmericasBarometer country aggregates
 * (wave I, keyless mirror path for the gated source LAPOP_ACCESS).
 *
 * Upstream: LAPOP Lab's own Data Playground backend, published by the official
 * `lapop-central` org on Hugging Face (`gm26_shiny_data_en.rds`, grand-merge
 * subset, 2004-2026, ~426k respondents x 85 columns). No key, no account.
 *
 * Licence posture (LAPOP/CGD Datasets Usage Agreement): research and
 * non-commercial use, NO redistribution of the data files, aggregated
 * statistical reporting only, and every output carries the acknowledgment in
 * `LAPOP_ACKNOWLEDGMENT`. So this adapter:
 *   - downloads the microdata into memory only, never writes it to disk;
 *   - emits weighted country-wave percentages (weight1500), nothing else;
 *   - drops any country-wave with fewer than `MIN_VALID_N` valid answers.
 *
 * The file is not a versioned API: it is pinned by HF commit SHA
 * (`LAPOP_HF_REVISION`). When the Space moves on, the adapter keeps reading
 * the pinned revision and warns so a human re-pins deliberately. Schema drift
 * (missing columns, changed codebooks) raises `LapopSchemaError` inside the
 * pure parser; `run()` logs it as a loud error and returns [] (the ingest
 * contract is never-throw, and an empty run leaves existing cells untouched).
 *
 * Not shipped (dated 2026-09-30): jc10 (coup tolerance under crime) and b1
 * (courts guarantee a fair trial). Neither was asked in the 2025/26 wave, so
 * every cell's latest point would be 2023 and fail check-vintage on arrival.
 * Re-add when a wave that asks them lands in the pinned file.
 *
 * Year = modal fieldwork year of the country-wave (the 2025/26 wave has
 * countries in the field in both years; LAPOP's app relabels them all 2026).
 */
import {
  fetchBuffer,
  fetchJson,
  ISO2_TO_ISO3,
  ISO3_COUNTRIES,
  ISO3_TO_ISO2,
  type Adapter,
  type IndicatorData,
  type IndicatorSpec,
  type SeriesPoint,
} from "../../lib";
import { dataFrameColumns, readRds, type RColumn } from "./lapop-rds";

export const LAPOP_HF_SPACE = "lapop-central/lapop-playground-eng";
/** Pinned HF commit of the Space (lastModified 2026-09-09). */
export const LAPOP_HF_REVISION = "7dd6357b49302786b9876573f9bac2832b23cbce";
export const LAPOP_FILE = "gm26_shiny_data_en.rds";
export const LAPOP_URL_ROOT = "https://www.vanderbilt.edu/cgd/americasbarometer/";
export const LAPOP_ACKNOWLEDGMENT =
  "These data were supplied by LAPOP Lab at Vanderbilt University, which takes no responsibility for any interpretation of the data.";

/** Minimum unweighted valid answers for a country-wave point to be published. */
export const MIN_VALID_N = 300;

export class LapopSchemaError extends Error {
  constructor(msg: string) {
    super(`[lapop] schema drift: ${msg}`);
    this.name = "LapopSchemaError";
  }
}

export function lapopFileUrl(revision = LAPOP_HF_REVISION): string {
  return `https://huggingface.co/spaces/${LAPOP_HF_SPACE}/resolve/${revision}/${LAPOP_FILE}`;
}

/**
 * Citation deep link: the pinned file page on HF, with the row filter the
 * value was computed from (`pais_lab=<ISO2>`). Strictly more specific than
 * the AmericasBarometer landing (`LAPOP_URL_ROOT`).
 */
export function lapopCountryUrl(iso3: string, revision = LAPOP_HF_REVISION): string {
  const iso2 = ISO3_TO_ISO2[iso3] ?? iso3;
  return `https://huggingface.co/spaces/${LAPOP_HF_SPACE}/blob/${revision}/${LAPOP_FILE}#pais_lab=${iso2}`;
}

export interface LapopItem {
  /** Column in the RDS file. */
  variable: string;
  /** Inclusive answer-code range counted as "yes" for the percentage. */
  range: [number, number];
  /** Codebook guard: these codes must carry these labels (case-insensitive substring). */
  expectLabels: Record<number, string>;
  spec: IndicatorSpec;
}

const UNIT = "% de encuestados";

function spec(o: {
  id: string;
  variable: string;
  label_es: string;
  label_en: string;
  good_direction: IndicatorSpec["good_direction"];
  pillars: string[];
}): IndicatorSpec {
  return {
    id: o.id,
    label_es: o.label_es,
    label_en: o.label_en,
    unit: UNIT,
    good_direction: o.good_direction,
    pillars: o.pillars,
    source_key: "LAPOP",
    source_name: "LAPOP Lab · AmericasBarometer (Vanderbilt)",
    citation_prefix: `lapop-${o.variable}`,
    source_url: (iso3: string) => lapopCountryUrl(iso3),
  };
}

export const LAPOP_ITEMS: LapopItem[] = [
  {
    variable: "ing4",
    range: [5, 7],
    expectLabels: { 1: "disagree", 7: "agree" },
    spec: spec({
      id: "lapop_democracy_support",
      variable: "ing4",
      label_es: "Apoyo a la democracia (ing4, 5-7 en escala 1-7)",
      label_en: "Support for democracy (ing4, 5-7 on 1-7 scale)",
      good_direction: "up",
      pillars: ["gobernanza-democratica"],
    }),
  },
  {
    variable: "pn4",
    range: [3, 4],
    expectLabels: { 1: "very dissatisfied", 4: "very satisfied" },
    spec: spec({
      id: "lapop_democracy_satisfaction",
      variable: "pn4",
      label_es: "Satisfacción con el funcionamiento de la democracia (pn4)",
      label_en: "Satisfaction with how democracy works (pn4)",
      good_direction: "up",
      pillars: ["gobernanza-democratica"],
    }),
  },
  {
    variable: "b47a",
    range: [5, 7],
    expectLabels: { 1: "not at all", 7: "a lot" },
    spec: spec({
      id: "lapop_trust_elections",
      variable: "b47a",
      label_es: "Confianza en las elecciones (b47a, 5-7 en escala 1-7)",
      label_en: "Trust in elections (b47a, 5-7 on 1-7 scale)",
      good_direction: "up",
      pillars: ["gobernanza-democratica"],
    }),
  },
  {
    variable: "b18",
    range: [5, 7],
    expectLabels: { 1: "not at all", 7: "a lot" },
    spec: spec({
      id: "lapop_trust_police",
      variable: "b18",
      label_es: "Confianza en la policía (b18, 5-7 en escala 1-7)",
      label_en: "Trust in the police (b18, 5-7 on 1-7 scale)",
      good_direction: "up",
      pillars: ["seguridad"],
    }),
  },
  {
    variable: "vic1ext",
    range: [2, 2],
    expectLabels: { 1: "no", 2: "yes" },
    spec: spec({
      id: "lapop_crime_victimization",
      variable: "vic1ext",
      label_es: "Victimización por delincuencia en los últimos 12 meses (vic1ext)",
      label_en: "Crime victimization in the past 12 months (vic1ext)",
      good_direction: "down",
      pillars: ["seguridad"],
    }),
  },
  {
    variable: "aoj11",
    range: [1, 2],
    expectLabels: { 1: "very unsafe", 4: "very safe" },
    spec: spec({
      id: "lapop_neighborhood_insecurity",
      variable: "aoj11",
      label_es: "Se siente inseguro en su barrio (aoj11, algo o muy inseguro)",
      label_en: "Feels unsafe in own neighborhood (aoj11, somewhat or very unsafe)",
      good_direction: "down",
      pillars: ["seguridad"],
    }),
  },
  {
    variable: "exc6",
    range: [1, 1],
    expectLabels: { 0: "no", 1: "yes" },
    spec: spec({
      id: "lapop_bribe_request_official",
      variable: "exc6",
      label_es: "Un empleado público le pidió un soborno en el último año (exc6)",
      label_en: "A public official asked for a bribe in the past year (exc6)",
      good_direction: "down",
      pillars: ["justicia-estado-derecho"],
    }),
  },
  {
    variable: "it1",
    range: [3, 4],
    expectLabels: { 1: "untrustworthy", 4: "very trustworthy" },
    spec: spec({
      id: "lapop_interpersonal_trust",
      variable: "it1",
      label_es: "Confianza interpersonal en su comunidad (it1, algo o muy confiable)",
      label_en: "Interpersonal trust in own community (it1, somewhat or very trustworthy)",
      good_direction: "up",
      pillars: ["cohesion-social-inclusion"],
    }),
  },
  {
    variable: "fs2",
    range: [1, 1],
    expectLabels: { 0: "no", 1: "yes" },
    spec: spec({
      id: "lapop_food_insecurity",
      variable: "fs2",
      label_es: "Hogar se quedó sin alimentos en los últimos 3 meses (fs2)",
      label_en: "Household ran out of food in the past 3 months (fs2)",
      good_direction: "down",
      pillars: ["cohesion-social-inclusion"],
    }),
  },
];

export const REQUIRED_COLUMNS = ["pais_lab", "wave", "year", "weight1500", ...LAPOP_ITEMS.map((i) => i.variable)];

/** Structural + codebook guard. Throws `LapopSchemaError` on any drift. */
export function assertLapopSchema(cols: Map<string, RColumn>, items: LapopItem[] = LAPOP_ITEMS): void {
  for (const c of ["pais_lab", "wave", "year", "weight1500", ...items.map((i) => i.variable)]) {
    if (!cols.has(c)) throw new LapopSchemaError(`missing column "${c}"`);
  }
  const pais = cols.get("pais_lab")!;
  if (pais.kind !== "str") throw new LapopSchemaError("pais_lab is not a character column");
  for (const c of ["wave", "year", "weight1500"]) {
    if (cols.get(c)!.kind !== "num") throw new LapopSchemaError(`${c} is not numeric`);
  }
  const waveLabels = cols.get("wave")!.labels;
  if (!waveLabels || waveLabels.get(1) !== "2004") {
    throw new LapopSchemaError(`wave codebook changed (1 -> ${waveLabels?.get(1) ?? "none"})`);
  }
  for (const it of items) {
    const col = cols.get(it.variable)!;
    if (col.kind !== "num") throw new LapopSchemaError(`${it.variable} is not numeric`);
    for (const [code, want] of Object.entries(it.expectLabels)) {
      const got = col.labels?.get(Number(code)) ?? "";
      if (!got.toLowerCase().includes(want)) {
        throw new LapopSchemaError(`${it.variable} code ${code} label "${got}" (expected ~"${want}")`);
      }
    }
  }
}

export interface LapopCell {
  iso3: string;
  wave: number;
  year: number;
  pct: number;
  n: number;
}

/**
 * Weighted share (weight1500) of valid answers inside `item.range`, per
 * country x wave. Only ISO3_COUNTRIES geos; NA / not-asked / non-positive
 * weights excluded; points under MIN_VALID_N dropped. Pure, no network.
 */
export function lapopCells(cols: Map<string, RColumn>, item: LapopItem, minN = MIN_VALID_N): LapopCell[] {
  const pais = cols.get("pais_lab")!.str!;
  const wave = cols.get("wave")!.num!;
  const year = cols.get("year")!.num!;
  const w = cols.get("weight1500")!.num!;
  const x = cols.get(item.variable)!.num!;
  const [lo, hi] = item.range;
  const lac = new Set<string>(ISO3_COUNTRIES);

  type Acc = { num: number; den: number; n: number; years: Map<number, number> };
  const acc = new Map<string, Acc>();
  for (let i = 0; i < x.length; i++) {
    const v = x[i];
    const wi = w[i];
    const wv = wave[i];
    if (!Number.isFinite(v) || !Number.isFinite(wi) || wi <= 0 || !Number.isFinite(wv)) continue;
    const iso3 = pais[i] ? ISO2_TO_ISO3[pais[i]!] : undefined;
    if (!iso3 || !lac.has(iso3)) continue;
    const key = `${iso3}|${wv}`;
    let a = acc.get(key);
    if (!a) acc.set(key, (a = { num: 0, den: 0, n: 0, years: new Map() }));
    a.den += wi;
    a.n += 1;
    if (v >= lo && v <= hi) a.num += wi;
    const y = year[i];
    if (Number.isFinite(y)) a.years.set(y, (a.years.get(y) ?? 0) + 1);
  }

  const out: LapopCell[] = [];
  for (const [key, a] of acc) {
    if (a.n < minN || a.den <= 0 || a.years.size === 0) continue;
    const [iso3, wv] = key.split("|");
    const modalYear = [...a.years].sort((p, q) => q[1] - p[1] || q[0] - p[0])[0][0];
    const pct = Math.round((a.num / a.den) * 1000) / 10;
    if (pct < 0 || pct > 100) throw new LapopSchemaError(`${item.variable} ${key} out of range ${pct}`);
    out.push({ iso3, wave: Number(wv), year: modalYear, pct, n: a.n });
  }
  return out;
}

/** Cells -> ascending series per ISO3; a later wave wins a fieldwork-year tie. */
export function seriesFromCells(cells: LapopCell[]): Map<string, SeriesPoint[]> {
  const by = new Map<string, Map<number, { wave: number; value: number }>>();
  for (const c of cells) {
    let m = by.get(c.iso3);
    if (!m) by.set(c.iso3, (m = new Map()));
    const prev = m.get(c.year);
    if (!prev || c.wave > prev.wave) m.set(c.year, { wave: c.wave, value: c.pct });
  }
  const out = new Map<string, SeriesPoint[]>();
  for (const [iso3, m] of by) {
    const s = [...m].map(([year, { value }]) => ({ year, value })).sort((a, b) => a.year - b.year);
    if (s.length) out.set(iso3, s);
  }
  return out;
}

/** Full pure pipeline from raw RDS bytes to IndicatorData (8-country floor). */
export function indicatorsFromRds(bytes: Uint8Array, items: LapopItem[] = LAPOP_ITEMS, minN = MIN_VALID_N): IndicatorData[] {
  const cols = dataFrameColumns(readRds(bytes));
  assertLapopSchema(cols, items);
  const out: IndicatorData[] = [];
  for (const it of items) {
    const byCountry = seriesFromCells(lapopCells(cols, it, minN));
    if (byCountry.size < 8) {
      console.warn(`  [lapop] ${it.spec.id}: ${byCountry.size} countries < 8 floor, skipped`);
      continue;
    }
    out.push({ spec: it.spec, byCountry });
  }
  return out;
}

export const adapterLapopAmericasBarometer: Adapter = {
  name: "LAPOP AmericasBarometer (HF playground mirror)",
  run: async () => {
    const meta = await fetchJson<{ sha?: string }>(`https://huggingface.co/api/spaces/${LAPOP_HF_SPACE}`, {
      retries: 1,
      timeoutMs: 20_000,
    });
    if (meta?.sha && meta.sha !== LAPOP_HF_REVISION) {
      console.warn(
        `  [lapop] Space moved to ${meta.sha} (pinned ${LAPOP_HF_REVISION}); reading the pinned revision, re-pin deliberately`,
      );
    }
    const buf = await fetchBuffer(lapopFileUrl(), { retries: 2, timeoutMs: 180_000 });
    if (!buf) {
      console.warn("  [lapop] download failed, no data this run");
      return [];
    }
    try {
      const data = indicatorsFromRds(new Uint8Array(buf));
      console.log(`  [lapop] ${data.length} indicators · ${LAPOP_ACKNOWLEDGMENT}`);
      return data;
    } catch (e) {
      console.error(`  ✗ [lapop] PARSER GUARD TRIPPED: ${(e as Error).message}`);
      return [];
    }
  },
};
