/**
 * inpe-prodes.ts · INPE PRODES annual deforestation by Brazilian state (UF),
 * Legal Amazon + Cerrado, for the ADM1 series layer
 * (public/data/parameter-cache-adm1-series/medio-ambiente-clima__BRA__<slug>__inpe_prodes.json).
 *
 * Upstream (TerraBrasilis, INPE · CC BY-SA 4.0), all keyless static JSON behind
 * the official PRODES dashboards:
 *
 *   Legal Amazon · OFFICIAL annual rate ("taxa"), per UF, 1988→latest
 *     GET  {FILES}/rates{releaseYear}.json
 *     The filename embeds the release year: try current year, fall back to
 *     current-1 (rates2026.json = 404 on 2026-09-30, rates2025.json = 200).
 *
 *   Cerrado · annual increment ("incremento"), per UF, from the dashboard's
 *     own aggregate (no rates file exists for Cerrado)
 *     GET  {FILES}/data/prodes_cerrado.json
 *     Periods before 2012/2013 are BIENNIAL (2000-2002, 2002-2004, ...) and the
 *     first period is the 1500-2000 accumulated mask. Only 12-month periods are
 *     kept; nothing is split or interpolated.
 *
 *   UF names for the numeric `loiname` ids come from the dashboard config
 *     GET  {FILES}/config/loinames/prodes_{legal_amazon|cerrado}.json
 *     (the `uf` loi, gid 1). The Legal Amazon map is also pinned below and the
 *     bake asserts both agree, plus a known-year check (PRODES 2004 published
 *     state table: MT 11,814 · PA 8,870 · RO 3,858 km²).
 *
 * Honesty: real fetched values only; a UF/year the source lacks is absent, never
 * filled. Every fetch returns null on failure (never throws); the parsers are
 * pure and exported for tests.
 */

import { fetchJson } from "./lib";

export const FILES_BASE = "https://terrabrasilis.dpi.inpe.br/app/prodes/dashboard/deforestation/files";

export const ratesUrl = (releaseYear: number): string => `${FILES_BASE}/rates${releaseYear}.json`;
export const cerradoDataUrl = (): string => `${FILES_BASE}/data/prodes_cerrado.json`;
export const loinamesUrl = (biome: "legal_amazon" | "cerrado"): string =>
  `${FILES_BASE}/config/loinames/prodes_${biome}.json`;

/** Human-facing dashboard pages (cited alongside the data file). */
export const AMZ_DASHBOARD_URL =
  "https://terrabrasilis.dpi.inpe.br/app/dashboard/deforestation/biomes/legal_amazon/rates";
export const CER_DASHBOARD_URL =
  "https://terrabrasilis.dpi.inpe.br/app/dashboard/deforestation/biomes/cerrado/increments";

/**
 * Pinned Legal Amazon loiname → UF map (verified 2026-09-30 against
 * config/loinames/prodes_legal_amazon.json AND the PRODES 2004 state table).
 */
export const AMZ_LOINAME_TO_UF: Record<number, string> = {
  18277: "Rondônia",
  18278: "Acre",
  18279: "Amazonas",
  18280: "Roraima",
  18281: "Pará",
  18282: "Amapá",
  18283: "Tocantins",
  18285: "Mato Grosso",
  18288: "Maranhão",
};

/** Published PRODES 2004 state rates (km²), used as a mapping tripwire. */
export const AMZ_KNOWN_2004: Record<string, number> = {
  "Mato Grosso": 11814,
  "Pará": 8870,
  "Rondônia": 3858,
};

export interface Pt { year: number; value: number }
export interface UfSeries { uf: string; slug: string; series: Pt[] }

/**
 * Same algorithm as slugifyState() in src/lib/state-adm1.ts (NFD, strip
 * diacritics, lowercase, drop apostrophes, non-alnum → "-", trim). Kept local so
 * scripts need not import a React module; the test asserts parity.
 */
export function slugifyUf(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Parse config/loinames/*.json → gid → UF name (only the `uf` loi). */
export function parseUfLoinames(body: unknown): Map<number, string> {
  const out = new Map<number, string>();
  const lois = (body as { lois?: Array<{ name?: string; loinames?: Array<{ gid?: number; loiname?: string }> }> })?.lois;
  if (!Array.isArray(lois)) return out;
  const uf = lois.find((l) => l?.name === "uf");
  for (const r of uf?.loinames ?? []) {
    const gid = Number(r?.gid);
    const name = typeof r?.loiname === "string" ? r.loiname.trim() : "";
    if (Number.isInteger(gid) && name) out.set(gid, name);
  }
  return out;
}

type Period = {
  startDate?: { year?: number };
  endDate?: { year?: number };
  features?: Array<{ loi?: number; loiname?: number; areas?: Array<{ type?: number; area?: number }> }>;
};

/**
 * Generic per-UF parser for the dashboard period files. Keeps only loi==1 (UF)
 * rows, only 12-month periods (endYear - startYear === 1; the series year is the
 * PRODES year = endYear, i.e. Aug(Y-1) to Jul(Y)), and only finite, non-negative
 * areas. A gid missing from `ufByGid` is dropped with a warning (never guessed).
 */
export function parseUfPeriods(
  body: unknown,
  ufByGid: Map<number, string>,
  opts: { decimals: number } = { decimals: 0 },
): UfSeries[] {
  const periods = (body as { periods?: Period[] })?.periods;
  if (!Array.isArray(periods)) return [];
  const byUf = new Map<string, Map<number, number>>();
  const unknown = new Set<number>();
  const f = 10 ** opts.decimals;
  for (const p of periods) {
    const sy = Number(p?.startDate?.year);
    const ey = Number(p?.endDate?.year);
    if (!Number.isInteger(sy) || !Number.isInteger(ey) || ey - sy !== 1) continue;
    for (const feat of p.features ?? []) {
      if (feat?.loi !== 1) continue;
      const gid = Number(feat.loiname);
      const uf = ufByGid.get(gid);
      if (!uf) { unknown.add(gid); continue; }
      let sum = 0;
      let n = 0;
      for (const a of feat.areas ?? []) {
        const v = Number(a?.area);
        if (Number.isFinite(v) && v >= 0) { sum += v; n++; }
      }
      if (!n) continue;
      const m = byUf.get(uf) ?? new Map<number, number>();
      if (m.has(ey)) continue; // duplicate period upstream: keep the first, never add twice
      m.set(ey, Math.round(sum * f) / f);
      byUf.set(uf, m);
    }
  }
  if (unknown.size) console.warn(`  inpe-prodes: dropped unknown UF loiname ids ${[...unknown].join(",")}`);
  return [...byUf.entries()]
    .map(([uf, m]) => ({
      uf,
      slug: slugifyUf(uf),
      series: [...m.entries()].sort((a, b) => a[0] - b[0]).map(([year, value]) => ({ year, value })),
    }))
    .sort((a, b) => a.slug.localeCompare(b.slug));
}

/** Biome total per year = sum over UFs, only for years where every UF reported. */
export function biomeTotal(rows: UfSeries[], decimals = 0): Pt[] {
  const years = new Map<number, { sum: number; n: number }>();
  for (const r of rows) for (const p of r.series) {
    const y = years.get(p.year) ?? { sum: 0, n: 0 };
    y.sum += p.value; y.n++;
    years.set(p.year, y);
  }
  const f = 10 ** decimals;
  return [...years.entries()]
    .filter(([, v]) => v.n === rows.length)
    .sort((a, b) => a[0] - b[0])
    .map(([year, v]) => ({ year, value: Math.round(v.sum * f) / f }));
}

/** Throws (bake aborts, nothing written) when the pinned map or 2004 check disagrees. */
export function assertAmazonMapping(live: Map<number, string>, rows: UfSeries[]): void {
  for (const [gid, uf] of Object.entries(AMZ_LOINAME_TO_UF)) {
    const l = live.get(Number(gid));
    if (l !== uf) throw new Error(`inpe-prodes: loiname ${gid} is "${l}" upstream, pinned "${uf}"`);
  }
  for (const [uf, v] of Object.entries(AMZ_KNOWN_2004)) {
    const got = rows.find((r) => r.uf === uf)?.series.find((p) => p.year === 2004)?.value;
    if (got !== v) throw new Error(`inpe-prodes: ${uf} 2004 = ${got}, published ${v}`);
  }
}

export interface ProdesFetch {
  releaseYear: number;
  ratesUrl: string;
  amazon: UfSeries[];
  cerrado: UfSeries[];
}

/** Live fetch. Returns null parts on failure, never throws on network. */
export async function fetchProdes(now = new Date()): Promise<ProdesFetch | null> {
  let releaseYear = 0;
  let rates: unknown = null;
  for (const y of [now.getUTCFullYear(), now.getUTCFullYear() - 1]) {
    rates = await fetchJson(ratesUrl(y), { retries: 1, timeoutMs: 60_000 });
    if (rates && Array.isArray((rates as { periods?: unknown }).periods)) { releaseYear = y; break; }
    rates = null;
  }
  const [amzNames, cerNames, cerData] = await Promise.all([
    fetchJson(loinamesUrl("legal_amazon"), { retries: 1, timeoutMs: 60_000 }),
    fetchJson(loinamesUrl("cerrado"), { retries: 1, timeoutMs: 60_000 }),
    fetchJson(cerradoDataUrl(), { retries: 1, timeoutMs: 120_000 }),
  ]);
  if (!rates) { console.warn("  inpe-prodes: no rates{YYYY}.json for current or previous year"); return null; }
  // Live config wins when reachable; the pinned map is the fallback. Either way
  // the pinned map + 2004 tripwire must agree, or the bake aborts.
  const liveAmz = parseUfLoinames(amzNames);
  const amzMap = liveAmz.size
    ? liveAmz
    : new Map(Object.entries(AMZ_LOINAME_TO_UF).map(([k, v]) => [Number(k), v] as [number, string]));
  const amazon = parseUfPeriods(rates, amzMap, { decimals: 0 });
  assertAmazonMapping(amzMap, amazon);
  const cerMap = parseUfLoinames(cerNames);
  const cerrado = cerData && cerMap.size ? parseUfPeriods(cerData, cerMap, { decimals: 1 }) : [];
  if (!cerrado.length) console.warn("  inpe-prodes: Cerrado data or loinames unavailable; Cerrado skipped");
  return { releaseYear, ratesUrl: ratesUrl(releaseYear), amazon, cerrado };
}

// ─── Cell builder ─────────────────────────────────────────────────────────────

export const AMZ_METRIC = {
  key: "amz",
  indicator_id: "inpe_prodes_amz_deforestation_km2",
  label_es: "Deforestación anual PRODES Amazonía Legal (tasa oficial, km²)",
  label_en: "PRODES Legal Amazon annual deforestation (official rate, km²)",
  unit: "km²/año",
  source: "INPE · PRODES Amazonía Legal (TerraBrasilis)",
  national_label_es: "Total Amazonía Legal (suma de los 9 estados)",
};
export const CER_METRIC = {
  key: "cer",
  indicator_id: "inpe_prodes_cerrado_deforestation_km2",
  label_es: "Deforestación anual PRODES Cerrado (incremento, km²)",
  label_en: "PRODES Cerrado annual deforestation (increment, km²)",
  unit: "km²/año",
  source: "INPE · PRODES Cerrado (TerraBrasilis)",
  national_label_es: "Total bioma Cerrado (suma de los 13 estados)",
};

export const amzCitationId = (releaseYear: number) => `inpe-prodes-amz-uf-${releaseYear}`;
export const cerCitationId = (lastYear: number) => `inpe-prodes-cer-uf-${lastYear}`;

function round1(n: number): number { return Math.round(n * 10) / 10; }
function cagr(a: number, b: number, yrs: number): number {
  if (yrs <= 0 || a <= 0 || b <= 0) return 0;
  return round1((Math.pow(b / a, 1 / yrs) - 1) * 100);
}

export interface Citation {
  id: string; source: string; title: string; url: string; retrieved_at: string; year: number; note: string;
}

export interface BakeOut { cells: Array<{ file: string; cell: Record<string, unknown> }>; citations: Citation[] }

/**
 * Build one medio-ambiente-clima series cell per UF. Legal Amazon states carry
 * the official Amazon rate as their headline series (Cerrado increment, where it
 * exists, rides in `detail[]` with its own citation); Cerrado-only states carry
 * the Cerrado increment. The two measures are never summed: one is a corrected
 * official rate, the other a mapped increment.
 */
export function buildCells(f: ProdesFetch, retrievedAt: string): BakeOut {
  const amzTotal = biomeTotal(f.amazon, 0);
  const cerTotal = biomeTotal(f.cerrado, 1);
  const cerLast = cerTotal.at(-1)?.year ?? 0;
  const amzCit = amzCitationId(f.releaseYear);
  const cerCit = cerCitationId(cerLast);
  const citations: Citation[] = [];
  if (f.amazon.length) citations.push({
    id: amzCit,
    source: AMZ_METRIC.source,
    title: `Tasa anual de deforestación PRODES por estado, Amazonía Legal 1988–${amzTotal.at(-1)?.year} (rates${f.releaseYear}.json)`,
    url: f.ratesUrl,
    retrieved_at: retrievedAt,
    year: amzTotal.at(-1)?.year ?? f.releaseYear,
    note: `Tasa oficial PRODES (año PRODES = agosto a julio). Panel: ${AMZ_DASHBOARD_URL}. Licencia CC BY-SA 4.0.`,
  });
  if (f.cerrado.length) citations.push({
    id: cerCit,
    source: CER_METRIC.source,
    title: `Incremento anual de deforestación PRODES Cerrado por estado, ${cerTotal[0]?.year}–${cerLast} (prodes_cerrado.json)`,
    url: cerradoDataUrl(),
    retrieved_at: retrievedAt,
    year: cerLast,
    note: `Incremento anual mapeado por PRODES Cerrado (no es una tasa corregida). Solo periodos de 12 meses; los bienales 2000–2012 se excluyen. Panel: ${CER_DASHBOARD_URL}. Licencia CC BY-SA 4.0.`,
  });

  const cells: BakeOut["cells"] = [];
  const cerBySlug = new Map(f.cerrado.map((r) => [r.slug, r]));
  const amzSlugs = new Set(f.amazon.map((r) => r.slug));
  const mk = (
    row: UfSeries,
    metric: typeof AMZ_METRIC,
    total: Pt[],
    citation_id: string,
    source_url: string,
    detail: unknown[],
  ) => {
    const s = row.series;
    if (s.length < 2) return;
    const natBy = new Map(total.map((p) => [p.year, p.value]));
    const national_series: Pt[] = [];
    const delta_series: Pt[] = [];
    for (const p of s) {
      const nv = natBy.get(p.year);
      if (nv == null || nv <= 0) continue;
      national_series.push({ year: p.year, value: nv });
      delta_series.push({ year: p.year, value: round1(((p.value - nv) / nv) * 100) });
    }
    const first = s[0]!;
    const last = s[s.length - 1]!;
    cells.push({
      file: `medio-ambiente-clima__BRA__${row.slug}__inpe_prodes.json`,
      cell: {
        parameter: "medio-ambiente-clima",
        geography_iso: "BRA",
        state_slug: row.slug,
        state_name: row.uf,
        indicator_id: metric.indicator_id,
        metric_label_es: metric.label_es,
        metric_label_en: metric.label_en,
        unit: metric.unit,
        good_direction: "down",
        source: metric.source,
        source_url,
        citation_id,
        coverage: "official",
        confidence: "high",
        first_year: first.year,
        last_year: last.year,
        state_first: first.value,
        state_last: last.value,
        state_cagr_pct: cagr(first.value, last.value, last.year - first.year),
        national_label_es: metric.national_label_es,
        national_first: national_series[0]?.value ?? null,
        national_last: national_series.at(-1)?.value ?? null,
        national_series,
        state_series: s,
        delta_series,
        detail,
        notes_es:
          `${metric.label_es}, ${row.uf} (BRA), serie ${first.year}–${last.year}. Año PRODES = agosto del año anterior a julio. ` +
          `La serie "nacional" es el ${metric.national_label_es.toLowerCase()}, no todo Brasil; delta = participación del estado menos 100 %. Fuente: ${metric.source}, CC BY-SA 4.0.`,
        provenance: "cited",
        generated_at: retrievedAt,
        vintage_year: last.year,
      },
    });
  };

  for (const row of f.amazon) {
    const cer = cerBySlug.get(row.slug);
    const detail = cer && cer.series.length >= 2
      ? [{
          indicator_id: CER_METRIC.indicator_id,
          metric_label_es: CER_METRIC.label_es,
          unit: CER_METRIC.unit,
          source: CER_METRIC.source,
          source_url: cerradoDataUrl(),
          citation_id: cerCit,
          series: cer.series,
        }]
      : [];
    mk(row, AMZ_METRIC, amzTotal, amzCit, f.ratesUrl, detail);
  }
  for (const row of f.cerrado) {
    if (amzSlugs.has(row.slug)) continue; // carried in the Amazon cell's detail[]
    mk(row, CER_METRIC, cerTotal, cerCit, cerradoDataUrl(), []);
  }
  cells.sort((a, b) => a.file.localeCompare(b.file));
  return { cells, citations };
}
