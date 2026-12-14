#!/usr/bin/env bun
/**
 * anatel-broadband.ts · ANATEL fixed broadband (BLF) + mobile (SMP) accesses by
 * UF, from the Plano de Dados Abertos "paineis_de_dados/acessos" zips.
 *
 * Destination: ADM1 (Brazil only, 27 UFs + national). This is NOT a
 * country_series `Adapter`: a single-country source can never clear the
 * 8-country floor, so nothing here is meant for GAP_ADAPTERS. The flow is the
 * SESNSP pattern (scripts/bake-adm1-sesnsp.ts):
 *
 *   1. build-snapshot (network, offline, minutes):
 *        bun run scripts/sources/gap/wave-h/anatel-broadband.ts --build [--dry-run] [--only=blf|smp]
 *      Reads each zip's central directory from the tail with HTTP Range, then
 *      range-fetches ONE entry at a time and raw-inflates it as a stream. The
 *      1.0 GB / 3.2 GB zips are never downloaded whole. The WIDE `*_Colunas.csv`
 *      twins of the per-period microdata (same rows, one column per month,
 *      5-50x smaller) are summed by UF per month; SMP 2005-2018 comes from the
 *      long `Acessos_Telefonia_Movel_2005-2018_Modalidade.csv` (has UF). Only
 *      the UF x month aggregate is kept; no microdata is stored.
 *      Writes scripts/sources/gap/wave-h/data/anatel-uf-acessos.json.
 *   2. bake (no network): scripts/sources/adm1/bake-anatel.ts turns the snapshot into
 *      parameter-cache-adm1-series + parameter-cache-adm1 cells.
 *
 *   Probe only (network, prints UF densities + national reconciliation, writes nothing):
 *        bun run scripts/sources/gap/wave-h/anatel-broadband.ts --probe
 *
 * Honesty rules baked in here:
 *   - Year-end stock = December of that year. A past year with no December
 *     row is DROPPED, never filled from November. Only the newest year may
 *     use its latest published month, and that month is recorded.
 *   - UF sums must reconcile with the zip's own national *_Total.csv
 *     (monthly) to within 0.5%, else that month is rejected.
 *   - The pre-computed Densidade_*.csv files carry empty or broken values
 *     before 2026-04 (BLF 2025-12..2026-03 is a denominator defect: SP 0.086,
 *     Brasil 93.99). Only the LATEST month is taken, and only when every UF
 *     plus Brasil falls inside a plausibility band. No density history.
 *
 * License: Plano de Dados Abertos Anatel (Decreto 8.777/2016), free reuse with
 * attribution. Registry posture cc-by, redistribute true.
 */
import { createInflateRaw } from "node:zlib";
import { writeFileSync, mkdirSync, existsSync, readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";

// ─── Constants ─────────────────────────────────────────────────────────────

export const ANATEL_BASE = "https://www.anatel.gov.br/dadosabertos/paineis_de_dados/acessos";
export const ANATEL_BLF_ZIP = `${ANATEL_BASE}/acessos_banda_larga_fixa.zip`;
export const ANATEL_SMP_ZIP = `${ANATEL_BASE}/acessos_telefonia_movel.zip`;
/** Human panels (more specific than the ANATEL url_root https://www.anatel.gov.br/dados). */
export const ANATEL_BLF_PANEL = "https://www.gov.br/anatel/pt-br/dados/acessos/banda-larga-fixa";
export const ANATEL_SMP_PANEL = "https://www.gov.br/anatel/pt-br/dados/acessos/telefonia-movel";

/** The 27 federative units (ISO 3166-2 BR-XX suffix = Anatel UF column). */
export const BRA_UFS = [
  "AC", "AL", "AP", "AM", "BA", "CE", "DF", "ES", "GO", "MA", "MT", "MS", "MG", "PA",
  "PB", "PR", "PE", "PI", "RJ", "RN", "RS", "RO", "RR", "SC", "SP", "SE", "TO",
] as const;
const UF_SET = new Set<string>(BRA_UFS);

const UA = "Mozilla/5.0 (Futuros data pipeline; +https://futuros.xyz)";

// ─── ZIP central directory (pure) ──────────────────────────────────────────

export interface ZipEntry {
  name: string;
  method: number; // 0 stored, 8 deflate
  compSize: number;
  uncompSize: number;
  localOffset: number;
}

/**
 * Locate the central directory from a tail buffer. `tail` holds the last
 * `tail.length` bytes of a file of `fileSize` bytes. Handles ZIP64.
 */
export function parseEocd(tail: Buffer, fileSize: number): { cdOffset: number; cdSize: number; total: number } | null {
  const tailStart = fileSize - tail.length;
  let eocd = -1;
  for (let i = tail.length - 22; i >= 0; i--) {
    if (tail.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) return null;
  let total = tail.readUInt16LE(eocd + 10);
  let cdSize = tail.readUInt32LE(eocd + 12);
  let cdOffset = tail.readUInt32LE(eocd + 16);
  if (cdOffset === 0xffffffff || cdSize === 0xffffffff || total === 0xffff) {
    // ZIP64 end-of-central-directory locator sits 20 bytes before the EOCD.
    const loc = eocd - 20;
    if (loc < 0 || tail.readUInt32LE(loc) !== 0x07064b50) return null;
    const z64Abs = Number(tail.readBigUInt64LE(loc + 8));
    const z64 = z64Abs - tailStart;
    if (z64 < 0 || tail.readUInt32LE(z64) !== 0x06064b50) return null;
    total = Number(tail.readBigUInt64LE(z64 + 32));
    cdSize = Number(tail.readBigUInt64LE(z64 + 40));
    cdOffset = Number(tail.readBigUInt64LE(z64 + 48));
  }
  return { cdOffset, cdSize, total };
}

/** Parse central-directory file headers (with ZIP64 extra fields). */
export function parseCentralDirectory(cd: Buffer): ZipEntry[] {
  const out: ZipEntry[] = [];
  let p = 0;
  while (p + 46 <= cd.length && cd.readUInt32LE(p) === 0x02014b50) {
    const method = cd.readUInt16LE(p + 10);
    let compSize = cd.readUInt32LE(p + 20);
    let uncompSize = cd.readUInt32LE(p + 24);
    const nameLen = cd.readUInt16LE(p + 28);
    const extraLen = cd.readUInt16LE(p + 30);
    const commentLen = cd.readUInt16LE(p + 32);
    let localOffset = cd.readUInt32LE(p + 42);
    const name = cd.subarray(p + 46, p + 46 + nameLen).toString("utf8");
    let e = p + 46 + nameLen;
    const eEnd = e + extraLen;
    while (e + 4 <= eEnd) {
      const id = cd.readUInt16LE(e);
      const sz = cd.readUInt16LE(e + 2);
      if (id === 0x0001) {
        let q = e + 4;
        if (uncompSize === 0xffffffff) { uncompSize = Number(cd.readBigUInt64LE(q)); q += 8; }
        if (compSize === 0xffffffff) { compSize = Number(cd.readBigUInt64LE(q)); q += 8; }
        if (localOffset === 0xffffffff) { localOffset = Number(cd.readBigUInt64LE(q)); q += 8; }
      }
      e += 4 + sz;
    }
    out.push({ name, method, compSize, uncompSize, localOffset });
    p = eEnd + commentLen;
  }
  return out;
}

// ─── Network (best-effort, never throws out of the public helpers) ─────────

async function rangeFetch(url: string, start: number, end: number, timeoutMs = 60_000): Promise<Buffer | null> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const r = await fetch(url, {
        headers: { Range: `bytes=${start}-${end}`, "User-Agent": UA },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (r.status !== 206) { console.warn(`[anatel] range ${start}-${end} → HTTP ${r.status}`); continue; }
      return Buffer.from(await r.arrayBuffer());
    } catch (e) {
      console.warn(`[anatel] range ${start}-${end} attempt ${attempt + 1}: ${(e as Error).message}`);
    }
  }
  return null;
}

async function headSize(url: string): Promise<{ size: number; lastModified: string | null } | null> {
  try {
    const r = await fetch(url, { method: "HEAD", headers: { "User-Agent": UA }, signal: AbortSignal.timeout(30_000) });
    if (!r.ok) return null;
    const size = Number(r.headers.get("content-length"));
    if (!Number.isFinite(size) || size <= 0) return null;
    return { size, lastModified: r.headers.get("last-modified") };
  } catch {
    return null;
  }
}

export async function listZipEntries(url: string): Promise<{ entries: ZipEntry[]; lastModified: string | null } | null> {
  const head = await headSize(url);
  if (!head) { console.warn(`[anatel] HEAD failed: ${url}`); return null; }
  const tailLen = Math.min(head.size, 256 * 1024);
  const tail = await rangeFetch(url, head.size - tailLen, head.size - 1);
  if (!tail) return null;
  const eocd = parseEocd(tail, head.size);
  if (!eocd) { console.warn(`[anatel] no EOCD in ${url}`); return null; }
  const tailStart = head.size - tailLen;
  const cd = eocd.cdOffset >= tailStart
    ? tail.subarray(eocd.cdOffset - tailStart, eocd.cdOffset - tailStart + eocd.cdSize)
    : await rangeFetch(url, eocd.cdOffset, eocd.cdOffset + eocd.cdSize - 1);
  if (!cd) return null;
  return { entries: parseCentralDirectory(cd), lastModified: head.lastModified };
}

/**
 * Stream one entry: range-fetch its compressed bytes and raw-inflate them,
 * calling `onLine` per decoded line (latin1-safe: Anatel CSVs are UTF-8 with
 * BOM; header names are normalized by the caller). Returns false on failure.
 */
export async function streamEntryLines(url: string, entry: ZipEntry, onLine: (line: string) => void): Promise<boolean> {
  const lh = await rangeFetch(url, entry.localOffset, entry.localOffset + 29);
  if (!lh || lh.readUInt32LE(0) !== 0x04034b50) { console.warn(`[anatel] bad local header: ${entry.name}`); return false; }
  const dataStart = entry.localOffset + 30 + lh.readUInt16LE(26) + lh.readUInt16LE(28);
  const dataEnd = dataStart + entry.compSize - 1;
  if (entry.method !== 8 && entry.method !== 0) { console.warn(`[anatel] unsupported method ${entry.method}: ${entry.name}`); return false; }

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const r = await fetch(url, {
        headers: { Range: `bytes=${dataStart}-${dataEnd}`, "User-Agent": UA },
        signal: AbortSignal.timeout(45 * 60_000),
      });
      if (r.status !== 206 || !r.body) { console.warn(`[anatel] entry ${entry.name} → HTTP ${r.status}`); continue; }
      const decoder = new TextDecoder("utf-8");
      let carry = "";
      const feed = (chunk: Uint8Array, final = false) => {
        const text = carry + decoder.decode(chunk, { stream: !final });
        const parts = text.split("\n");
        carry = parts.pop() ?? "";
        for (const l of parts) onLine(l.endsWith("\r") ? l.slice(0, -1) : l);
      };
      if (entry.method === 0) {
        for await (const chunk of r.body as unknown as AsyncIterable<Uint8Array>) feed(chunk);
      } else {
        const inflater = createInflateRaw();
        const done = new Promise<void>((res, rej) => {
          inflater.on("data", (c: Buffer) => feed(c));
          inflater.on("end", () => res());
          inflater.on("error", rej);
        });
        for await (const chunk of r.body as unknown as AsyncIterable<Uint8Array>) {
          if (!inflater.write(chunk)) await new Promise((res) => inflater.once("drain", res));
        }
        inflater.end();
        await done;
      }
      feed(new Uint8Array(), true);
      if (carry) onLine(carry);
      return true;
    } catch (e) {
      console.warn(`[anatel] stream ${entry.name} attempt ${attempt + 1}: ${(e as Error).message}`);
    }
  }
  return false;
}

// ─── CSV aggregation (pure) ────────────────────────────────────────────────

/** Normalize a header cell: strip BOM, quotes, diacritics; lowercase. */
export function normHeader(h: string): string {
  return h.replace(/^﻿/, "").replace(/^"|"$/g, "").normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();
}

function splitRow(line: string): string[] {
  return line.split(";").map((c) => c.replace(/^"|"$/g, "").trim());
}

/** Parse a pt-BR or plain number ("1.234,5" / "1234.5" / "1234"). null on blank. */
export function parseNum(s: string | undefined): number | null {
  if (s == null) return null;
  const t = s.trim();
  if (t === "") return null;
  const norm = t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t;
  const n = Number(norm);
  return Number.isFinite(n) ? n : null;
}

/** Month key "YYYY-MM". */
export const ym = (y: number, m: number) => `${y}-${String(m).padStart(2, "0")}`;

/**
 * Streaming sum of `Acessos` by (Ano, Mês, UF) over a per-year microdata CSV.
 * Rows with a UF outside the 27 or a non-numeric count are ignored (counted).
 */
export class AcessosAggregator {
  private idx: { ano: number; mes: number; uf: number; acessos: number } | null = null;
  /** key "YYYY-MM" → UF → sum */
  readonly byMonth = new Map<string, Map<string, number>>();
  rows = 0;
  rejected = 0;

  push(line: string): void {
    if (!line) return;
    if (!this.idx) {
      const h = splitRow(line).map(normHeader);
      const ano = h.indexOf("ano"), mes = h.indexOf("mes"), uf = h.indexOf("uf"), acessos = h.indexOf("acessos");
      if (ano < 0 || mes < 0 || uf < 0 || acessos < 0) throw new Error(`unexpected header: ${h.join("|")}`);
      this.idx = { ano, mes, uf, acessos };
      return;
    }
    const c = splitRow(line);
    const y = Number(c[this.idx.ano]), m = Number(c[this.idx.mes]);
    const uf = (c[this.idx.uf] ?? "").toUpperCase();
    const v = parseNum(c[this.idx.acessos]);
    if (!Number.isInteger(y) || !Number.isInteger(m) || m < 1 || m > 12 || !UF_SET.has(uf) || v == null) {
      this.rejected++;
      return;
    }
    this.rows++;
    const k = ym(y, m);
    let byUf = this.byMonth.get(k);
    if (!byUf) { byUf = new Map(); this.byMonth.set(k, byUf); }
    byUf.set(uf, (byUf.get(uf) ?? 0) + v);
  }
}

/** Row filter: `col` is a normalized header; `match` gets the upper-cased cell value. */
export interface ExcludeRule { col: string; match: (value: string) => boolean }

/**
 * Streaming sum over a WIDE `*_Colunas.csv` entry: identifying columns plus one
 * column per month ("YYYY-MM"). Same rows as the long microdata, pivoted, and
 * 5-50x smaller compressed. Blank month cells mean "no access that month" and
 * add nothing; they are never read as zero-filled data points.
 */
export class WideAcessosAggregator {
  private uf = -1;
  private excl = -1;
  private months: Array<[number, string]> = [];
  /**
   * `exclude` drops rows whose column (normalized header) holds one of the
   * values. SMP needs it: Anatel's headline Acessos_Telefonia_Movel_Total.csv
   * excludes machine-to-machine lines and PONTO_DE_SERVICO. Verified live
   * 2026-09-30 against Total.csv, exact to the unit:
   *   2026-07: 279,184,156 all rows - 35,078,944 M2M - 23,755,490 PONTO_DE_SERVICO = 220,349,722
   *   2020-12: 234,067,474 all rows - 17,838,366 M2M_PADRAO - 10,394,159 M2M_ESPECIAL
   *            - 168 OCIOSO_M2M_ESPECIAL = 205,834,781 (older files spell M2M three ways)
   * A requested exclusion column missing from the header is an error, never a silent no-op.
   */
  constructor(private readonly exclude?: ExcludeRule) {}
  readonly byMonth = new Map<string, Map<string, number>>();
  rows = 0;
  rejected = 0;
  excluded = 0;

  push(line: string): void {
    if (!line) return;
    if (this.uf < 0) {
      const h = splitRow(line).map(normHeader);
      this.uf = h.indexOf("uf");
      if (this.exclude) {
        this.excl = h.indexOf(this.exclude.col);
        if (this.excl < 0) throw new Error(`exclusion column "${this.exclude.col}" not in header`);
      }
      this.months = h.map((x, i) => [i, x] as [number, string]).filter(([, x]) => /^\d{4}-\d{2}$/.test(x));
      if (this.uf < 0 || !this.months.length) throw new Error(`unexpected wide header: ${h.slice(0, 16).join("|")}`);
      for (const [, k] of this.months) this.byMonth.set(k, new Map());
      return;
    }
    const c = line.split(";");
    const uf = (c[this.uf] ?? "").replace(/"/g, "").trim().toUpperCase();
    if (!UF_SET.has(uf)) { this.rejected++; return; }
    if (this.excl >= 0 && this.exclude!.match((c[this.excl] ?? "").replace(/"/g, "").trim().toUpperCase())) { this.excluded++; return; }
    this.rows++;
    for (const [i, k] of this.months) {
      const cell = c[i];
      if (!cell) continue;
      const v = parseNum(cell.replace(/"/g, ""));
      if (v == null) continue;
      const m = this.byMonth.get(k)!;
      m.set(uf, (m.get(uf) ?? 0) + v);
    }
  }
}

/**
 * Merge per-entry month maps. Entries must not overlap in time: a month
 * already claimed by an earlier entry is kept and the later copy is reported,
 * never summed twice.
 */
export function mergeMonths(parts: Array<{ name: string; byMonth: Map<string, Map<string, number>> }>): { byMonth: Map<string, Map<string, number>>; overlaps: string[] } {
  const byMonth = new Map<string, Map<string, number>>();
  const overlaps: string[] = [];
  for (const p of parts) {
    for (const [k, v] of p.byMonth) {
      if (!v.size) continue;
      if (byMonth.has(k)) { overlaps.push(`${k}@${p.name}`); continue; }
      byMonth.set(k, v);
    }
  }
  return { byMonth, overlaps };
}

/** Parse Acessos_Banda_Larga_Fixa_Total.csv (Ano;Mês;Acessos) → "YYYY-MM" → total. */
export function parseNationalTotal(lines: string[]): Map<string, number> {
  const out = new Map<string, number>();
  if (!lines.length) return out;
  const h = splitRow(lines[0]!).map(normHeader);
  const ano = h.indexOf("ano"), mes = h.indexOf("mes"), acc = h.indexOf("acessos");
  if (ano < 0 || mes < 0 || acc < 0) return out;
  for (const l of lines.slice(1)) {
    if (!l.trim()) continue;
    const c = splitRow(l);
    const y = Number(c[ano]), m = Number(c[mes]), v = parseNum(c[acc]);
    if (Number.isInteger(y) && Number.isInteger(m) && v != null) out.set(ym(y, m), v);
  }
  return out;
}

export interface DensityRow { period: string; geo: string; level: string; value: number }

/**
 * Parse Densidade_*.csv rows at Brasil / UF level. Columns:
 * Ano;Mês;UF;Município;Código IBGE;Densidade;Nível Geográfico Densidade.
 * Empty densities are dropped (they are the norm before 2026-04).
 */
export class DensityCollector {
  private idx: { ano: number; mes: number; uf: number; dens: number; nivel: number } | null = null;
  readonly rows: DensityRow[] = [];
  push(line: string): void {
    if (!line) return;
    if (!this.idx) {
      const h = splitRow(line).map(normHeader);
      const ano = h.indexOf("ano"), mes = h.indexOf("mes"), uf = h.indexOf("uf"), dens = h.indexOf("densidade");
      const nivel = h.findIndex((x) => x.startsWith("nivel"));
      if (ano < 0 || mes < 0 || uf < 0 || dens < 0 || nivel < 0) throw new Error(`unexpected density header: ${h.join("|")}`);
      this.idx = { ano, mes, uf, dens, nivel };
      return;
    }
    const c = splitRow(line);
    const level = normHeader(c[this.idx.nivel] ?? "");
    if (level !== "brasil" && level !== "uf") return;
    const v = parseNum(c[this.idx.dens]);
    const y = Number(c[this.idx.ano]), m = Number(c[this.idx.mes]);
    if (v == null || !Number.isInteger(y) || !Number.isInteger(m)) return;
    const geo = level === "brasil" ? "BR" : (c[this.idx.uf] ?? "").toUpperCase();
    if (level === "uf" && !UF_SET.has(geo)) return;
    this.rows.push({ period: ym(y, m), geo, level, value: v });
  }
}

/**
 * Latest month whose Brasil + all 27 UF densities are present and inside
 * [lo, hi]. Returns null (never a partial month) when no month qualifies.
 * Only the newest complete month is considered: an older "good" month is
 * not substituted when the newest one is broken.
 */
export function latestPlausibleDensity(rows: DensityRow[], lo: number, hi: number): { period: string; brasil: number; byUf: Record<string, number> } | null {
  const periods = [...new Set(rows.map((r) => r.period))].sort();
  const latest = periods[periods.length - 1];
  if (!latest) return null;
  const at = rows.filter((r) => r.period === latest);
  const brasil = at.find((r) => r.geo === "BR")?.value;
  const byUf: Record<string, number> = {};
  for (const r of at) if (r.geo !== "BR") byUf[r.geo] = r.value;
  if (brasil == null || brasil < lo || brasil > hi) return null;
  for (const uf of BRA_UFS) {
    const v = byUf[uf];
    if (v == null || v < lo || v > hi) return null;
  }
  return { period: latest, brasil, byUf };
}

export interface YearEnd { year: number; month: number; value: number }

/**
 * Year-end stock per UF: December of each year; the newest year may use its
 * latest month. A past year lacking December is dropped (no carry-back).
 * Months whose national UF sum fails `accept` are skipped entirely.
 */
export function yearEndByUf(
  byMonth: Map<string, Map<string, number>>,
  accept: (period: string, nationalSum: number) => boolean = () => true,
): { byUf: Record<string, YearEnd[]>; national: YearEnd[] } {
  const good = new Map<string, Map<string, number>>();
  for (const [k, byUf] of byMonth) {
    if (byUf.size !== BRA_UFS.length) continue; // partial month → dropped
    const sum = [...byUf.values()].reduce((a, b) => a + b, 0);
    if (accept(k, sum)) good.set(k, byUf);
  }
  const keys = [...good.keys()].sort();
  const lastKey = keys[keys.length - 1];
  const lastYear = lastKey ? Number(lastKey.slice(0, 4)) : NaN;
  const pick = new Map<number, string>();
  for (const k of keys) {
    const y = Number(k.slice(0, 4)), m = Number(k.slice(5, 7));
    if (m === 12) pick.set(y, k);
  }
  if (lastKey && Number(lastKey.slice(5, 7)) !== 12) pick.set(lastYear, lastKey);
  const byUf: Record<string, YearEnd[]> = {};
  const national: YearEnd[] = [];
  for (const y of [...pick.keys()].sort((a, b) => a - b)) {
    const k = pick.get(y)!;
    const m = Number(k.slice(5, 7));
    const row = good.get(k)!;
    let sum = 0;
    for (const uf of BRA_UFS) {
      const v = row.get(uf)!;
      sum += v;
      (byUf[uf] ??= []).push({ year: y, month: m, value: v });
    }
    national.push({ year: y, month: m, value: sum });
  }
  return { byUf, national };
}

// ─── Snapshot (the committed derived aggregate) ────────────────────────────

export interface DensityLatest { period: string; unit: string; brasil: number; by_uf: Record<string, number>; entry: string }
export interface Reconciliation { period: string; uf_sum: number; total_csv: number | null }

export interface AnatelSeriesBlock {
  zip_url: string;
  panel_url: string;
  zip_last_modified: string | null;
  entries: string[];
  national: YearEnd[];
  by_uf: Record<string, YearEnd[]>;
  /** Every year-end month used, plus every month rejected, vs the zip's own *_Total.csv. */
  reconciliation: Reconciliation[];
  density_latest: DensityLatest | null;
}

export interface AnatelSnapshot {
  retrieved_at: string;
  license: string;
  blf: AnatelSeriesBlock;
  smp: AnatelSeriesBlock;
}

async function collectEntry(url: string, entries: ZipEntry[], name: string, sink: { push(l: string): void }): Promise<boolean> {
  const e = entries.find((x) => x.name === name);
  if (!e) { console.warn(`[anatel] entry not found: ${name}`); return false; }
  const t0 = Date.now();
  let ok = false;
  try {
    ok = await streamEntryLines(url, e, (l) => sink.push(l));
  } catch (err) {
    console.warn(`[anatel] ${name}: ${(err as Error).message}`);
  }
  console.log(`  ${ok ? "✓" : "✗"} ${name} (${(e.compSize / 1e6).toFixed(1)} MB compressed) ${((Date.now() - t0) / 1000).toFixed(0)}s`);
  return ok;
}

/** BLF: every wide per-period entry (e.g. `..._2019_2020_Colunas.csv`, `..._2026_Colunas.csv`). */
export const BLF_WIDE_RE = /^Acessos_Banda_Larga_Fixa_\d{4}(?:[-_]\d{4})?_Colunas\.csv$/;
/** SMP 2005-2018: long file WITH a UF column (the 2005-200901 wide file has no UF). */
export const SMP_LONG_HIST = "Acessos_Telefonia_Movel_2005-2018_Modalidade.csv";
/** SMP 2019+: wide half-year entries. */
export const SMP_WIDE_RE = /^Acessos_Telefonia_Movel_\d{4}_[12]S_Colunas\.csv$/;

/** Product types outside Anatel's headline mobile count (see WideAcessosAggregator). */
export const SMP_EXCLUDE: ExcludeRule = {
  col: "tipo de produto",
  match: (v) => v.includes("M2M") || v === "PONTO_DE_SERVICO",
};

/** Reconcile year-end UF sums against the zip's own national *_Total.csv (<= 0.5%). */
function reconciled(byMonth: Map<string, Map<string, number>>, total: Map<string, number>): { out: ReturnType<typeof yearEndByUf>; rec: Reconciliation[] } {
  const rec: Reconciliation[] = [];
  const out = yearEndByUf(byMonth, (period, sum) => {
    const t = total.get(period) ?? null;
    const ok = t != null && t > 0 && Math.abs(sum - t) / t <= 0.005;
    if (!ok) rec.push({ period, uf_sum: sum, total_csv: t });
    return ok;
  });
  for (const p of out.national) {
    const k = ym(p.year, p.month);
    rec.push({ period: k, uf_sum: p.value, total_csv: total.get(k) ?? null });
  }
  rec.sort((x, y) => x.period.localeCompare(y.period));
  return { out, rec };
}

async function buildBlock(
  url: string, panel: string,
  pick: (names: string[]) => Array<{ name: string; wide: boolean }>,
  exclude: ExcludeRule | undefined,
  totalName: string, densityName: string, densityBand: [number, number], densityUnit: string,
): Promise<AnatelSeriesBlock | null> {
  const z = await listZipEntries(url);
  if (!z) { console.warn(`[anatel] could not read zip directory: ${url}`); return null; }
  const totalLines: string[] = [];
  await collectEntry(url, z.entries, totalName, { push: (l) => totalLines.push(l) });
  const total = parseNationalTotal(totalLines);
  if (!total.size) { console.warn(`[anatel] ${totalName} empty: cannot reconcile, block skipped`); return null; }

  const parts: Array<{ name: string; byMonth: Map<string, Map<string, number>> }> = [];
  for (const { name, wide } of pick(z.entries.map((e) => e.name))) {
    const agg = wide ? new WideAcessosAggregator(exclude) : new AcessosAggregator();
    if (await collectEntry(url, z.entries, name, agg)) parts.push({ name, byMonth: agg.byMonth });
  }
  const { byMonth, overlaps } = mergeMonths(parts);
  if (overlaps.length) console.warn(`[anatel] overlapping months kept from first entry: ${overlaps.join(", ")}`);
  const { out, rec } = reconciled(byMonth, total);

  const dens = new DensityCollector();
  await collectEntry(url, z.entries, densityName, dens);
  const d = latestPlausibleDensity(dens.rows, densityBand[0], densityBand[1]);
  if (!d) console.warn(`[anatel] ${densityName}: latest month implausible or incomplete, not shipped`);

  return {
    zip_url: url, panel_url: panel, zip_last_modified: z.lastModified,
    entries: parts.map((p) => p.name), national: out.national, by_uf: out.byUf, reconciliation: rec,
    density_latest: d ? { period: d.period, unit: densityUnit, brasil: d.brasil, by_uf: d.byUf, entry: densityName } : null,
  };
}

export async function buildSnapshot(opts: { only?: "blf" | "smp" } = {}): Promise<AnatelSnapshot | null> {
  const blf = opts.only === "smp" ? null : await buildBlock(
    ANATEL_BLF_ZIP, ANATEL_BLF_PANEL,
    (names) => names.filter((n) => BLF_WIDE_RE.test(n)).sort().map((name) => ({ name, wide: true })),
    undefined,
    "Acessos_Banda_Larga_Fixa_Total.csv", "Densidade_Banda_Larga_Fixa.csv", [1, 100], "accesos/100 hogares",
  );
  const smp = opts.only === "blf" ? null : await buildBlock(
    ANATEL_SMP_ZIP, ANATEL_SMP_PANEL,
    (names) => [
      ...(names.includes(SMP_LONG_HIST) ? [{ name: SMP_LONG_HIST, wide: false }] : []),
      ...names.filter((n) => SMP_WIDE_RE.test(n)).sort().map((name) => ({ name, wide: true })),
    ],
    SMP_EXCLUDE,
    "Acessos_Telefonia_Movel_Total.csv", "Densidade_Telefonia_Movel.csv", [20, 250], "accesos/100 hab.",
  );
  if ((opts.only !== "smp" && !blf) || (opts.only !== "blf" && !smp)) return null;
  const empty = (url: string, panel: string): AnatelSeriesBlock => ({ zip_url: url, panel_url: panel, zip_last_modified: null, entries: [], national: [], by_uf: {}, reconciliation: [], density_latest: null });
  return {
    retrieved_at: new Date().toISOString().slice(0, 10),
    license: "Plano de Dados Abertos Anatel (Decreto 8.777/2016): uso livre com atribuição.",
    blf: blf ?? empty(ANATEL_BLF_ZIP, ANATEL_BLF_PANEL),
    smp: smp ?? empty(ANATEL_SMP_ZIP, ANATEL_SMP_PANEL),
  };
}

export const SNAPSHOT_PATH = resolve(import.meta.dir, "data/anatel-uf-acessos.json");

// ─── CLI ───────────────────────────────────────────────────────────────────

if (import.meta.main) {
  const args = process.argv.slice(2);
  const dry = args.includes("--dry-run");
  const onlyArg = args.find((a) => a.startsWith("--only="))?.slice(7);
  const only = onlyArg === "blf" || onlyArg === "smp" ? onlyArg : undefined;
  if (args.includes("--probe")) {
    for (const url of [ANATEL_BLF_ZIP, ANATEL_SMP_ZIP]) {
      const z = await listZipEntries(url);
      console.log(`\n${url} · last-modified ${z?.lastModified} · ${z?.entries.length ?? 0} entries`);
      for (const e of z?.entries ?? []) console.log(`  ${e.name}  ${(e.compSize / 1e6).toFixed(1)} MB`);
      if (!z) continue;
      const densName = url === ANATEL_BLF_ZIP ? "Densidade_Banda_Larga_Fixa.csv" : "Densidade_Telefonia_Movel.csv";
      const dc = new DensityCollector();
      await collectEntry(url, z.entries, densName, dc);
      const d = latestPlausibleDensity(dc.rows, url === ANATEL_BLF_ZIP ? 1 : 20, url === ANATEL_BLF_ZIP ? 100 : 250);
      console.log(`  latest plausible density: ${d ? `${d.period} Brasil ${d.brasil} · ` + Object.entries(d.byUf).map(([k, v]) => `${k} ${v}`).join(", ") : "none"}`);
    }
  } else if (args.includes("--build")) {
    const snap = await buildSnapshot({ only });
    if (!snap) { console.error("✗ snapshot failed; nothing written"); process.exit(1); }
    // --only=<block> refreshes one block and keeps the other from the committed snapshot.
    if (only && existsSync(SNAPSHOT_PATH)) {
      const prev = JSON.parse(readFileSync(SNAPSHOT_PATH, "utf8")) as AnatelSnapshot;
      const keep = only === "blf" ? "smp" : "blf";
      if (prev[keep]?.national?.length) snap[keep] = prev[keep];
    }
    const json = JSON.stringify(snap, null, 1) + "\n";
    console.log(`BLF national: ${snap.blf.national.map((p) => `${p.year}-${p.month}:${p.value}`).join(" ")}`);
    console.log(`SMP national: ${snap.smp.national.map((p) => `${p.year}-${p.month}:${p.value}`).join(" ")}`);
    if (dry) console.log(`(dry-run) would write ${SNAPSHOT_PATH} (${json.length} bytes)`);
    else { mkdirSync(dirname(SNAPSHOT_PATH), { recursive: true }); writeFileSync(SNAPSHOT_PATH, json); console.log(`✔ wrote ${SNAPSHOT_PATH}`); }
  } else {
    console.error("usage: anatel-broadband.ts --probe | --build [--only=blf|smp] [--dry-run]");
    process.exit(1);
  }
}
