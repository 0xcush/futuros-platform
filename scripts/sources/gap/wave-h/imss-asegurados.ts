/**
 * imss-asegurados.ts · IMSS "Asegurados" open data (datos.imss.gob.mx) →
 * per-state (ADM1) monthly aggregates for Mexico.
 *
 * Source: Instituto Mexicano del Seguro Social, conjunto "Asegurados" (asg-YYYY).
 * One pipe-delimited CSV per month-end snapshot, published ~8 days after the
 * month closes, license LIBRE USO MX (reuse + redistribution with attribution):
 *   http://datos.imss.gob.mx/sites/default/files/asg-YYYY-MM-DD.csv
 *   http://datos.imss.gob.mx/dataset/asgYYYY/resource/asg-YYYY-MM-DD   (record page)
 *
 * Gotchas (all verified live 2026-09-30):
 *   - HTTPS and /api/3 sit behind an Imperva WAF (503). Plain HTTP works.
 *   - Files are 200-410 MB. A single GET can end early on a 200; a truncated
 *     file silently drops the highest cve_entidad codes (rows are sorted by
 *     delegación), so the national total reads ~15M instead of ~22.8M. We
 *     download with parallel byte ranges, resume each range on failure and
 *     refuse the month unless every byte of Content-Length arrived.
 *   - The header carries a Latin-1 "ñ" (tamaño_patron): decode as latin1.
 *   - Columns differ across vintages (2026 adds ptpd and rango_uma), so every
 *     field is read by header name, never by position.
 *
 * Only aggregates leave this module: sums per cve_entidad (INEGI 1-32) and the
 * national sum over every row. The raw file lives in a temp dir and is deleted.
 *
 * Honesty rules: a month that fails to download is skipped (logged), never
 * filled; a state absent from a month has no point for it; no interpolation.
 */

import { open, unlink, stat } from "node:fs/promises";
import { createReadStream } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const IMSS_ASG_HOST = "http://datos.imss.gob.mx";
export const IMSS_ASG_URL_ROOT = "http://datos.imss.gob.mx/";
export const IMSS_SOURCE_KEY = "IMSS";
export const IMSS_SOURCE_NAME = "IMSS · Datos abiertos, Asegurados (asg)";
export const IMSS_CITATION_PREFIX = "imss-asg-";

/** Columns summed per state. Anything else in the row is ignored. */
export const IMSS_SUM_FIELDS = [
  "asegurados",
  "no_trabajadores",
  "ta",
  "teu",
  "tec",
  "ta_sal",
  "masa_sal_ta",
] as const;
export type ImssSumField = (typeof IMSS_SUM_FIELDS)[number];
export type ImssTotals = Record<ImssSumField, number>;

/**
 * INEGI cve_entidad → canonical ADM1 name exactly as in
 * src/data/adm1-units.ts (ADM1_BY_ISO3.MEX). The slug is slugifyState(name).
 * The test asserts every entry resolves to a real unit.
 */
export const INEGI_ENTIDAD_TO_ADM1: Record<number, { code: string; name: string; slug: string }> = {
  1: { code: "AGU", name: "Aguascalientes", slug: "aguascalientes" },
  2: { code: "BCN", name: "Baja California", slug: "baja-california" },
  3: { code: "BCS", name: "Baja California Sur", slug: "baja-california-sur" },
  4: { code: "CAM", name: "Campeche", slug: "campeche" },
  5: { code: "COA", name: "Coahuila", slug: "coahuila" },
  6: { code: "COL", name: "Colima", slug: "colima" },
  7: { code: "CHP", name: "Chiapas", slug: "chiapas" },
  8: { code: "CHH", name: "Chihuahua", slug: "chihuahua" },
  9: { code: "CMX", name: "Ciudad de México", slug: "ciudad-de-mexico" },
  10: { code: "DUR", name: "Durango", slug: "durango" },
  11: { code: "GUA", name: "Guanajuato", slug: "guanajuato" },
  12: { code: "GRO", name: "Guerrero", slug: "guerrero" },
  13: { code: "HID", name: "Hidalgo", slug: "hidalgo" },
  14: { code: "JAL", name: "Jalisco", slug: "jalisco" },
  15: { code: "MEX", name: "México", slug: "mexico" },
  16: { code: "MIC", name: "Michoacán", slug: "michoacan" },
  17: { code: "MOR", name: "Morelos", slug: "morelos" },
  18: { code: "NAY", name: "Nayarit", slug: "nayarit" },
  19: { code: "NLE", name: "Nuevo León", slug: "nuevo-leon" },
  20: { code: "OAX", name: "Oaxaca", slug: "oaxaca" },
  21: { code: "PUE", name: "Puebla", slug: "puebla" },
  22: { code: "QUE", name: "Querétaro", slug: "queretaro" },
  23: { code: "ROO", name: "Quintana Roo", slug: "quintana-roo" },
  24: { code: "SLP", name: "San Luis Potosí", slug: "san-luis-potosi" },
  25: { code: "SIN", name: "Sinaloa", slug: "sinaloa" },
  26: { code: "SON", name: "Sonora", slug: "sonora" },
  27: { code: "TAB", name: "Tabasco", slug: "tabasco" },
  28: { code: "TAM", name: "Tamaulipas", slug: "tamaulipas" },
  29: { code: "TLA", name: "Tlaxcala", slug: "tlaxcala" },
  30: { code: "VER", name: "Veracruz", slug: "veracruz" },
  31: { code: "YUC", name: "Yucatán", slug: "yucatan" },
  32: { code: "ZAC", name: "Zacatecas", slug: "zacatecas" },
};

/* ───────────────────────────── URLs ───────────────────────────── */

/** "2025-12" → "2025-12-31" (month-end, leap-aware). */
export function monthEnd(period: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(period);
  if (!m) throw new Error(`bad period ${period}`);
  const y = Number(m[1]);
  const mo = Number(m[2]);
  if (mo < 1 || mo > 12) throw new Error(`bad period ${period}`);
  const last = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  return `${m[1]}-${m[2]}-${String(last).padStart(2, "0")}`;
}

/** Raw monthly CSV (HTTP; HTTPS is WAF-blocked). */
export function imssAsgFileUrl(period: string): string {
  return `${IMSS_ASG_HOST}/sites/default/files/asg-${monthEnd(period)}.csv`;
}

/** Record page for one monthly resource: the citation deep link. */
export function imssAsgResourceUrl(period: string): string {
  const y = period.slice(0, 4);
  return `${IMSS_ASG_HOST}/dataset/asg${y}/resource/asg-${monthEnd(period)}`;
}

/* ───────────────────────────── parsing ───────────────────────────── */

export interface ImssMonthAggregate {
  period: string; // YYYY-MM
  file: string;
  file_url: string;
  resource_url: string;
  content_length: number | null;
  last_modified: string | null;
  rows: number;
  /** rows whose cve_entidad is not an INEGI 1-32 code (kept in national, not in any state) */
  unmapped_rows: number;
  unmapped: ImssTotals;
  national: ImssTotals;
  /** keyed by INEGI cve_entidad as a string ("1".."32") */
  states: Record<string, ImssTotals>;
}

export function zeroTotals(): ImssTotals {
  return { asegurados: 0, no_trabajadores: 0, ta: 0, teu: 0, tec: 0, ta_sal: 0, masa_sal_ta: 0 };
}

function num(s: string | undefined): number {
  if (s == null || s === "" || s === "NA") return 0;
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Streaming aggregator. Feed it the header line, then every data line.
 * Pure: no I/O, so the tests drive it with fixture text.
 */
export class ImssAggregator {
  private idx: Partial<Record<ImssSumField | "cve_entidad", number>> = {};
  private headerSeen = false;
  rows = 0;
  unmappedRows = 0;
  national = zeroTotals();
  unmapped = zeroTotals();
  states = new Map<number, ImssTotals>();

  pushLine(raw: string): void {
    const line = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
    if (!line) return;
    if (!this.headerSeen) {
      const cols = line.split("|").map((c) => c.trim().toLowerCase());
      const need: Array<ImssSumField | "cve_entidad"> = ["cve_entidad", ...IMSS_SUM_FIELDS];
      for (const k of need) {
        const i = cols.indexOf(k);
        if (i < 0) throw new Error(`IMSS asg header missing column ${k}`);
        this.idx[k] = i;
      }
      this.headerSeen = true;
      return;
    }
    const f = line.split("|");
    this.rows++;
    const ent = Number(f[this.idx.cve_entidad!]);
    const mapped = Number.isInteger(ent) && INEGI_ENTIDAD_TO_ADM1[ent] != null;
    let st: ImssTotals;
    if (mapped) {
      st = this.states.get(ent) ?? zeroTotals();
      this.states.set(ent, st);
    } else {
      this.unmappedRows++;
      st = this.unmapped;
    }
    for (const k of IMSS_SUM_FIELDS) {
      const v = num(f[this.idx[k]!]);
      st[k] += v;
      this.national[k] += v;
    }
  }

  result(meta: Pick<ImssMonthAggregate, "period" | "content_length" | "last_modified">): ImssMonthAggregate {
    if (!this.headerSeen) throw new Error("IMSS asg: no header seen");
    const states: Record<string, ImssTotals> = {};
    for (const [k, v] of [...this.states.entries()].sort((a, b) => a[0] - b[0])) states[String(k)] = roundTotals(v);
    return {
      period: meta.period,
      file: `asg-${monthEnd(meta.period)}.csv`,
      file_url: imssAsgFileUrl(meta.period),
      resource_url: imssAsgResourceUrl(meta.period),
      content_length: meta.content_length,
      last_modified: meta.last_modified,
      rows: this.rows,
      unmapped_rows: this.unmappedRows,
      unmapped: roundTotals(this.unmapped),
      national: roundTotals(this.national),
      states,
    };
  }
}

function roundTotals(t: ImssTotals): ImssTotals {
  const o = zeroTotals();
  for (const k of IMSS_SUM_FIELDS) o[k] = Math.round(t[k] * 100) / 100;
  return o;
}

/** Aggregate a whole CSV held in memory (tests, small files). */
export function aggregateImssText(text: string, period: string): ImssMonthAggregate {
  const agg = new ImssAggregator();
  for (const line of text.split("\n")) agg.pushLine(line);
  return agg.result({ period, content_length: null, last_modified: null });
}

/* ───────────────────────────── download ───────────────────────────── */

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const UA = "futuros-data/1.0 (+https://futuros.xyz; IMSS asg aggregate)";

async function headInfo(url: string): Promise<{ length: number; lastModified: string | null } | null> {
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const r = await fetch(url, { method: "HEAD", headers: { "user-agent": UA }, signal: AbortSignal.timeout(30_000) });
      if (r.status === 404) return null;
      if (!r.ok) throw new Error(`HEAD ${r.status}`);
      const len = Number(r.headers.get("content-length"));
      if (!Number.isFinite(len) || len <= 0) throw new Error("no content-length");
      return { length: len, lastModified: r.headers.get("last-modified") };
    } catch (e) {
      console.warn(`  imss HEAD ${url} attempt ${attempt + 1}: ${(e as Error).message}`);
      await sleep(2000 * (attempt + 1));
    }
  }
  return null;
}

/**
 * Download [start, end] (inclusive) into fh at the same offsets, resuming from
 * the last byte written after any error or early end. Returns bytes written.
 */
async function fetchRange(
  url: string,
  fh: Awaited<ReturnType<typeof open>>,
  start: number,
  end: number,
  maxAttempts = 40,
): Promise<number> {
  let pos = start;
  let attempts = 0;
  while (pos <= end && attempts < maxAttempts) {
    attempts++;
    try {
      const r = await fetch(url, {
        headers: { "user-agent": UA, range: `bytes=${pos}-${end}` },
        // generous idle budget: a stalled socket is aborted and resumed
        signal: AbortSignal.timeout(15 * 60_000),
      });
      if (r.status !== 206) throw new Error(`range status ${r.status}`);
      const reader = r.body!.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        let chunk = value;
        if (pos + chunk.length - 1 > end) chunk = chunk.subarray(0, end - pos + 1);
        await fh.write(chunk, 0, chunk.length, pos);
        pos += chunk.length;
        if (pos > end) break;
      }
    } catch (e) {
      console.warn(`  imss range ${start}-${end} resume at ${pos}: ${(e as Error).message}`);
      await sleep(1500 * Math.min(attempts, 10));
    }
  }
  return pos - start;
}

/**
 * Fetch one month-end file completely (parallel ranges + resume) and
 * aggregate it. Returns null on any failure: the month is then absent from
 * the snapshot, never guessed.
 */
export async function fetchImssMonth(
  period: string,
  opts: { parallel?: number; tmpDir?: string; keepFile?: boolean } = {},
): Promise<ImssMonthAggregate | null> {
  const url = imssAsgFileUrl(period);
  const head = await headInfo(url);
  if (!head) {
    console.warn(`  imss ${period}: no file at ${url} (skipped)`);
    return null;
  }
  const parallel = Math.max(1, opts.parallel ?? 8);
  const path = join(opts.tmpDir ?? tmpdir(), `imss-asg-${period}-${process.pid}.csv`);
  const fh = await open(path, "w");
  try {
    const size = head.length;
    const step = Math.ceil(size / parallel);
    const ranges: Array<[number, number]> = [];
    for (let s = 0; s < size; s += step) ranges.push([s, Math.min(size - 1, s + step - 1)]);
    const got = await Promise.all(ranges.map(([s, e]) => fetchRange(url, fh, s, e)));
    const total = got.reduce((a, b) => a + b, 0);
    await fh.close();
    const onDisk = (await stat(path)).size;
    if (total !== size || onDisk !== size) {
      console.warn(`  imss ${period}: incomplete ${total}/${size} bytes (disk ${onDisk}); month skipped`);
      return null;
    }
    const agg = new ImssAggregator();
    let carry = "";
    for await (const chunk of createReadStream(path, { encoding: "latin1", highWaterMark: 1 << 22 })) {
      const text = carry + (chunk as string);
      const lines = text.split("\n");
      carry = lines.pop() ?? "";
      for (const l of lines) agg.pushLine(l);
    }
    if (carry) agg.pushLine(carry);
    return agg.result({ period, content_length: size, last_modified: head.lastModified });
  } catch (e) {
    console.warn(`  imss ${period}: ${(e as Error).message}; month skipped`);
    return null;
  } finally {
    await fh.close().catch(() => {});
    if (!opts.keepFile) await unlink(path).catch(() => {});
  }
}

/* ───────────────────────────── snapshot → series ───────────────────────────── */

export interface ImssSnapshot {
  source_key: string;
  source_name: string;
  license: string;
  dataset_url_root: string;
  retrieved_at: string; // YYYY-MM-DD
  method_note: string;
  months: ImssMonthAggregate[];
}

export interface ImssIndicatorDef {
  id: string;
  short: string; // citation-id segment
  parameter: string; // exact parameter slug
  label_es: string;
  label_en: string;
  unit: string;
  good_direction: "up" | "down" | "neutral";
  /** null when the denominator is zero: the point is dropped, never filled */
  value: (t: ImssTotals) => number | null;
}

const r1 = (n: number) => Math.round(n * 10) / 10;
const r2 = (n: number) => Math.round(n * 100) / 100;

export const IMSS_INDICATORS: ImssIndicatorDef[] = [
  {
    id: "imss_trabajadores_asegurados",
    short: "ta",
    parameter: "trabajo-economia",
    label_es: "Puestos de trabajo afiliados al IMSS (trabajadores asegurados)",
    label_en: "Jobs registered with IMSS (insured workers)",
    unit: "puestos",
    good_direction: "up",
    value: (t) => (t.ta > 0 ? Math.round(t.ta) : null),
  },
  {
    id: "imss_salario_diario_promedio",
    short: "sbc",
    parameter: "trabajo-economia",
    label_es: "Salario base de cotización diario promedio IMSS (nominal)",
    label_en: "Average daily IMSS contribution base wage (nominal)",
    unit: "MXN/día",
    good_direction: "up",
    value: (t) => (t.ta_sal > 0 ? r2(t.masa_sal_ta / t.ta_sal) : null),
  },
  {
    id: "imss_asegurados_total",
    short: "aseg",
    parameter: "cohesion-social-inclusion",
    label_es: "Personas aseguradas en el IMSS (incluye no trabajadores)",
    label_en: "People insured by IMSS (incl. non-workers)",
    unit: "personas",
    good_direction: "up",
    value: (t) => (t.asegurados > 0 ? Math.round(t.asegurados) : null),
  },
  {
    id: "imss_empleo_eventual_share",
    short: "eventual",
    parameter: "trabajo-economia",
    label_es: "Proporción de empleo eventual en puestos IMSS ((teu+tec)/ta)",
    label_en: "Temporary-job share of IMSS jobs ((teu+tec)/ta)",
    unit: "%",
    good_direction: "down",
    value: (t) => (t.ta > 0 ? r1(((t.teu + t.tec) / t.ta) * 100) : null),
  },
];

export interface SeriesPt {
  year: number;
  value: number;
}

/** Annual series = December snapshots only (one month per year; no averaging, no mixing). */
export function decemberMonths(snap: ImssSnapshot): ImssMonthAggregate[] {
  return snap.months.filter((m) => m.period.endsWith("-12")).sort((a, b) => a.period.localeCompare(b.period));
}

export function latestMonth(snap: ImssSnapshot): ImssMonthAggregate | null {
  const s = [...snap.months].sort((a, b) => a.period.localeCompare(b.period));
  return s[s.length - 1] ?? null;
}

export function imssCitationId(def: ImssIndicatorDef, lastPeriod: string): string {
  return `${IMSS_CITATION_PREFIX}${def.short}-mex-${lastPeriod}`;
}

export interface ImssCellOut {
  file: string; // `<eje>__MEX__<slug>__<indicator_id>.json`
  cell: Record<string, unknown>;
}

function cagr(a: number, b: number, yrs: number): number {
  if (yrs <= 0 || a <= 0) return 0;
  return Math.round((Math.pow(b / a, 1 / yrs) - 1) * 1000) / 10;
}

/**
 * Build adm1-series-shaped cells (same fields as bake-adm1-sesnsp.ts, plus
 * indicator_id, monthly_series and latest_period). Annual points are the
 * December snapshots; the monthly tail lists every non-December month in the
 * snapshot too. A state with < 2 annual points gets no cell.
 */
export function buildImssCells(snap: ImssSnapshot, generatedAt: string): ImssCellOut[] {
  const decs = decemberMonths(snap);
  const latest = latestMonth(snap);
  if (!latest || decs.length < 2) return [];
  const months = [...snap.months].sort((a, b) => a.period.localeCompare(b.period));
  const out: ImssCellOut[] = [];
  for (const def of IMSS_INDICATORS) {
    const citationId = imssCitationId(def, latest.period);
    const nat: SeriesPt[] = [];
    for (const m of decs) {
      const v = def.value(m.national);
      if (v != null) nat.push({ year: Number(m.period.slice(0, 4)), value: v });
    }
    const natByYear = new Map(nat.map((p) => [p.year, p.value]));
    for (const [cve, unit] of Object.entries(INEGI_ENTIDAD_TO_ADM1)) {
      const st: SeriesPt[] = [];
      for (const m of decs) {
        const t = m.states[cve];
        if (!t) continue;
        const v = def.value(t);
        if (v != null) st.push({ year: Number(m.period.slice(0, 4)), value: v });
      }
      if (st.length < 2) continue;
      const monthly: Array<{ period: string; value: number; national: number | null }> = [];
      for (const m of months) {
        const t = m.states[cve];
        if (!t) continue;
        const v = def.value(t);
        if (v != null) monthly.push({ period: m.period, value: v, national: def.value(m.national) });
      }
      const national_series: SeriesPt[] = [];
      const delta_series: SeriesPt[] = [];
      for (const p of st) {
        const nv = natByYear.get(p.year);
        if (nv == null) continue;
        national_series.push({ year: p.year, value: nv });
        // Level indicators (counts) compare as a share of the national total;
        // rates/wages compare as % deviation from the national value.
        const isCount = def.unit === "puestos" || def.unit === "personas";
        delta_series.push({ year: p.year, value: isCount ? r1((p.value / nv) * 100) : r1(((p.value - nv) / nv) * 100) });
      }
      const f = st[0]!;
      const l = st[st.length - 1]!;
      const lastMonthly = monthly[monthly.length - 1];
      const isCount = def.unit === "puestos" || def.unit === "personas";
      out.push({
        file: `${def.parameter}__MEX__${unit.slug}__${def.id}.json`,
        cell: {
          parameter: def.parameter,
          indicator_id: def.id,
          geography_iso: "MEX",
          state_slug: unit.slug,
          state_name: unit.name,
          metric_label_es: def.label_es,
          metric_label_en: def.label_en,
          unit: def.unit,
          good_direction: def.good_direction,
          source: IMSS_SOURCE_NAME,
          source_url: latest.resource_url,
          citation_id: citationId,
          coverage: "official",
          confidence: "high",
          first_year: f.year,
          last_year: l.year,
          state_first: f.value,
          state_last: l.value,
          state_cagr_pct: cagr(f.value, l.value, l.year - f.year),
          national_first: national_series[0]?.value ?? null,
          national_last: national_series[national_series.length - 1]?.value ?? null,
          national_series,
          state_series: st,
          delta_series,
          delta_kind: isCount ? "share_of_national_pct" : "pct_vs_national",
          monthly_series: monthly,
          latest_period: lastMonthly?.period ?? null,
          latest_value: lastMonthly?.value ?? null,
          detail: [],
          notes_es:
            `${def.label_es}, ${unit.name} (MEX). Serie anual = corte al 31 de diciembre de cada año ` +
            `(${f.year}-${l.year}); ultimo corte mensual ${lastMonthly?.period ?? "n/d"}. ` +
            `Suma por cve_entidad INEGI ${cve} de los archivos mensuales asg-AAAA-MM-DD.csv del IMSS. ` +
            (def.id === "imss_salario_diario_promedio"
              ? "Promedio = masa_sal_ta / ta_sal (pesos corrientes, sin deflactar). "
              : "") +
            (isCount ? "delta_series = participacion del estado en el total nacional (%)." : "delta_series = % frente al valor nacional."),
          provenance: "cited",
          generated_at: generatedAt,
          vintage_year: l.year,
        },
      });
    }
  }
  return out;
}

/** One citation record per indicator (the files are national; the deep link is the monthly resource page). */
export function buildImssCitations(snap: ImssSnapshot): Array<Record<string, unknown>> {
  const latest = latestMonth(snap);
  const decs = decemberMonths(snap);
  if (!latest || decs.length < 2) return [];
  const y0 = decs[0]!.period.slice(0, 4);
  const y1 = decs[decs.length - 1]!.period.slice(0, 4);
  return IMSS_INDICATORS.map((def) => ({
    id: imssCitationId(def, latest.period),
    source: IMSS_SOURCE_NAME,
    title: `${def.label_es} (${def.label_en}) · México, 32 entidades, diciembre ${y0}-${y1} y ${latest.period}`,
    url: latest.resource_url,
    retrieved_at: `${snap.retrieved_at}T12:00:00.000Z`,
    year: Number(latest.period.slice(0, 4)),
    note:
      `Agregado por entidad federativa (cve_entidad INEGI) de los archivos mensuales ${decs
        .map((m) => m.file)
        .join(", ")}${decs.includes(latest) ? "" : `, ${latest.file}`}. Licencia LIBRE USO MX.`,
  }));
}
