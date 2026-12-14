/**
 * ChileCompra · Mercado Público purchase orders, folded to MONTHLY national
 * aggregates for Chile (HF layer, iso3 = CHL, period = YYYY-MM).
 *
 * KEYLESS MIRROR of the ticketed Mercado Público API (MERCADO_PUBLICO_TICKET).
 * The ticket is only needed for same-day "activas" feeds and per-day JSON
 * lookups; the historical monthly universe is published keyless by ChileCompra
 * itself as Datos Abiertos bulk files:
 *
 *   https://transparenciachc.blob.core.windows.net/oc-da/{YYYY}-{M}.zip
 *
 * (M unpadded). One zip per month, one member `{YYYY}-{M}.csv`, deflate with a
 * data descriptor (general-purpose bit 3, sizes unknown in the local header),
 * semicolon-delimited latin-1, ~100 columns, ONE ROW PER ITEM: an order with
 * five line items appears five times. Verified live 2026-09-30 on 2026-8:
 * 100.8 MB compressed, 734.8 MB CSV, 433,670 rows, 153,490 distinct orders,
 * every order's FechaEnvio inside 2026-08 (the file is keyed on the month the
 * order was SENT to the supplier, not created).
 *
 * WHY HF AND NOT country_series: Chile only (1 of 25 geos), far below the
 * 8-country floor, and the natural grain is monthly.
 *
 * WHAT IS FOLDED (per distinct `Codigo`, first row wins; order-level columns
 * repeat identically on every item row, checked on the full 2026-8 file):
 *   po_count                       distinct purchase orders sent in the month
 *   po_value_clp_bn                sum of MontoTotalOC_PesosChilenos (ChileCompra's
 *                                  own conversion to CLP of CLF/USD/UTM/EUR orders),
 *                                  nominal, billions of CLP
 *   direct_award_value_share_pct   value share of orders flagged EsTratoDirecto = "Si"
 *   direct_award_count_share_pct   count share of the same
 *   compra_agil_count_share_pct    count share of EsCompraAgil = "Si"
 *   framework_value_share_pct      value share of Tipo = "CM" (convenio marco)
 *
 * No supplier, buyer or item identity leaves this module: aggregates only.
 *
 * HONESTY / GUARDS (the endpoint is an undocumented blob path, so the parser
 * fails LOUDLY on drift instead of shipping a wrong number):
 *   - zip local header must be a deflate member, else the month is rejected;
 *   - every REQUIRED_COLUMNS header must be present, else the month is rejected;
 *   - more than 1% of orders sent outside the file's month -> rejected
 *     (it would mean the file is no longer keyed on FechaEnvio);
 *   - more than 0.5% of orders with an unparseable CLP amount -> rejected;
 *   - fewer than MIN_PO_COUNT orders -> rejected as truncated;
 *   - the current (incomplete) month is never fetched.
 * A rejected month is logged with console.error and simply absent. Nothing is
 * imputed. The adapter never throws.
 *
 * CAVEATS that must travel with any copy: amounts are self-declared by buyers
 * and subject to rectification (ChileCompra Términos y Condiciones, sección
 * "Datos Abiertos"); recent months are regenerated upstream (2026-6..8 were all
 * re-stamped 2026-09-30), so every refresh re-reads the trailing window.
 *
 * LICENSE: ChileCompra's Términos y Condiciones de uso state the Datos Abiertos
 * platform exists for "la reutilización de la información para el desarrollo de
 * nuevos informes o aplicaciones" (Ley 20.285). No explicit CC string was found
 * on the files or the portal; treated as open reuse with attribution, and only
 * aggregates are redistributed.
 */
import { createInflateRaw } from "node:zlib";
import { BROWSER_UA } from "../lib";
import { type HfObservation, periodToTs } from "./types";

export const CHILECOMPRA_OC_SOURCE = "CHILECOMPRA_OC" as const;
export const CHILECOMPRA_OC_VERSION = "oc-da-monthly-v1";
/** Trailing complete months to (re)read per run. Backfill with e.g. 36. */
export const CHILECOMPRA_OC_MONTHS_ENV = "CHILECOMPRA_OC_MONTHS";
export const CHILECOMPRA_OC_DEFAULT_MONTHS = 3;
export const CHILECOMPRA_OC_BASE = "https://transparenciachc.blob.core.windows.net/oc-da";
export const CHILECOMPRA_OC_GEO_METHOD = "national-total";

export const REQUIRED_COLUMNS = [
  "Codigo",
  "FechaEnvio",
  "Tipo",
  "EsTratoDirecto",
  "EsCompraAgil",
  "MontoTotalOC_PesosChilenos",
] as const;

/** A real full month is ~150k orders; 20k means a truncated or wrong file. */
export const MIN_PO_COUNT = 20_000;
const MAX_OFF_MONTH_SHARE = 0.01;
const MAX_UNPARSED_VALUE_SHARE = 0.005;

const BUDGET = {
  /** Abort one month after this many compressed bytes (real months ~100 MB). */
  maxBytesPerFile: 250 * 1024 * 1024,
  /** Stop opening new months after this many compressed bytes in total. */
  maxBytesTotal: 4 * 1024 * 1024 * 1024,
  /** Stop opening new months after this wall-clock budget. */
  deadlineMs: 25 * 60 * 1000,
  /** Per-file network timeout. */
  timeoutMs: 10 * 60 * 1000,
};

export interface ChilecompraOcFields {
  po_count: number;
  po_value_clp_bn: number;
  direct_award_value_share_pct: number;
  direct_award_count_share_pct: number;
  compra_agil_count_share_pct: number;
  framework_value_share_pct: number;
}

/**
 * Structurally an HfObservation once CHILECOMPRA_OC is in HF_SOURCES and the
 * six fields above are on HfObservation (registration step, shared files).
 */
export type ChilecompraOcObservation = Omit<HfObservation, "source"> & {
  source: typeof CHILECOMPRA_OC_SOURCE;
} & ChilecompraOcFields;

export interface ChilecompraOcResult {
  source: typeof CHILECOMPRA_OC_SOURCE;
  observations: ChilecompraOcObservation[];
  skipped?: boolean;
  skip_reason?: string;
  coverage_iso3: string[];
}

export interface YearMonth {
  year: number;
  month: number;
}

/** Upstream path uses an UNPADDED month: 2026-8.zip, not 2026-08.zip. */
export function chilecompraOcUrl(ym: YearMonth): string {
  return `${CHILECOMPRA_OC_BASE}/${ym.year}-${ym.month}.zip`;
}

export function periodOf(ym: YearMonth): string {
  return `${ym.year}-${String(ym.month).padStart(2, "0")}`;
}

/** The `n` most recent COMPLETE months before `now` (UTC), oldest first. */
export function trailingCompleteMonths(now: Date, n: number): YearMonth[] {
  const out: YearMonth[] = [];
  let y = now.getUTCFullYear();
  let m = now.getUTCMonth(); // 0-based current month == 1-based previous month
  for (let i = 0; i < n; i++) {
    if (m === 0) {
      y -= 1;
      m = 12;
    }
    out.push({ year: y, month: m });
    m -= 1;
  }
  return out.reverse();
}

/** "589466,5" / "2,8e+07" / "38556000" -> number; anything else -> null. */
export function parseClp(raw: string): number | null {
  const t = (raw ?? "").trim();
  if (!/^-?\d+(,\d+)?(e[+-]?\d+)?$/i.test(t)) return null;
  const v = Number(t.replace(",", "."));
  return Number.isFinite(v) ? v : null;
}

/**
 * Incremental RFC-4180-style parser for `;`-delimited text: quoted fields may
 * contain `;`, CR/LF and doubled quotes. Feed any chunking; rows are emitted
 * as soon as they are complete.
 */
export class SemicolonCsvParser {
  /**
   * Column indexes to materialise; null = all (the header row is always read
   * whole). Skipped columns are still parsed for boundaries but come back "".
   * On a 735 MB month this is the difference between minutes and seconds.
   */
  keep: Set<number> | null = null;
  private field = "";
  private row: string[] = [];
  private inQuotes = false;
  private quotePending = false; // saw `"` inside quotes; next char decides
  private fieldStarted = false;
  private lastWasCR = false;

  constructor(private readonly onRow: (cells: string[]) => void) {}

  private keeping(): boolean {
    return this.keep === null || this.keep.has(this.row.length);
  }

  private closeField(): void {
    this.row.push(this.field);
    this.field = "";
    this.fieldStarted = false;
  }

  push(chunk: string): void {
    const n = chunk.length;
    let i = 0;
    while (i < n) {
      if (this.quotePending) {
        this.quotePending = false;
        if (chunk.charCodeAt(i) === 34) {
          if (this.keeping()) this.field += '"';
          i++;
          continue;
        }
        this.inQuotes = false; // that quote closed the field; fall through
      }
      if (this.inQuotes) {
        const j = chunk.indexOf('"', i);
        if (j < 0) {
          if (this.keeping()) this.field += chunk.slice(i);
          i = n;
          break;
        }
        if (this.keeping() && j > i) this.field += chunk.slice(i, j);
        this.quotePending = true;
        i = j + 1;
        continue;
      }
      const c = chunk.charCodeAt(i);
      if (c === 10 && this.lastWasCR) {
        this.lastWasCR = false;
        i++;
        continue;
      }
      this.lastWasCR = false;
      if (c === 34 && !this.fieldStarted) {
        this.inQuotes = true;
        this.fieldStarted = true;
        i++;
      } else if (c === 59) {
        this.closeField();
        i++;
      } else if (c === 10 || c === 13) {
        this.lastWasCR = c === 13;
        this.closeField();
        this.emit();
        i++;
      } else {
        // Unquoted run: scan to the next delimiter and slice once.
        let j = i + 1;
        while (j < n) {
          const d = chunk.charCodeAt(j);
          if (d === 59 || d === 10 || d === 13) break;
          j++;
        }
        if (this.keeping()) this.field += chunk.slice(i, j);
        this.fieldStarted = true;
        i = j;
      }
    }
  }

  end(): void {
    if (this.quotePending) {
      this.quotePending = false;
      this.inQuotes = false;
    }
    if (this.field !== "" || this.row.length) {
      this.closeField();
      this.emit();
    }
  }

  private emit(): void {
    const r = this.row;
    this.row = [];
    if (r.length === 1 && r[0] === "") return; // blank line
    this.onRow(r);
  }
}

export type FoldResult =
  | { ok: true; fields: ChilecompraOcFields; rows: number; off_month: number; unparsed_value: number }
  | { ok: false; error: string };

export interface FoldOptions {
  minPoCount?: number;
}

const round = (v: number, d: number) => Math.round(v * 10 ** d) / 10 ** d;

/** Folds item rows of ONE month into order-level aggregates. */
export class OcMonthFolder {
  private idx: Record<string, number> | null = null;
  private error: string | null = null;
  private seen = new Set<string>();
  private rows = 0;
  private offMonth = 0;
  private unparsed = 0;
  private value = 0;
  private tdValue = 0;
  private tdCount = 0;
  private agCount = 0;
  private cmValue = 0;

  constructor(
    private readonly period: string,
    private readonly opts: FoldOptions = {},
  ) {}

  row(cells: string[]): void {
    if (this.error) return;
    if (!this.idx) {
      const idx: Record<string, number> = {};
      cells.forEach((c, i) => {
        idx[c.replace(/^﻿/, "").trim()] = i;
      });
      const missing = REQUIRED_COLUMNS.filter((c) => !(c in idx));
      if (missing.length) {
        this.error = `schema drift: header lacks ${missing.join(", ")}`;
        return;
      }
      this.idx = idx;
      return;
    }
    this.rows++;
    const ix = this.idx;
    const code = (cells[ix.Codigo] ?? "").trim();
    if (!code || this.seen.has(code)) return;
    this.seen.add(code);
    if (!(cells[ix.FechaEnvio] ?? "").startsWith(this.period)) this.offMonth++;
    const v = parseClp(cells[ix.MontoTotalOC_PesosChilenos] ?? "");
    const td = (cells[ix.EsTratoDirecto] ?? "").trim() === "Si";
    if (td) this.tdCount++;
    if ((cells[ix.EsCompraAgil] ?? "").trim() === "Si") this.agCount++;
    if (v === null) {
      this.unparsed++;
      return;
    }
    this.value += v;
    if (td) this.tdValue += v;
    if ((cells[ix.Tipo] ?? "").trim() === "CM") this.cmValue += v;
  }

  /** Indexes of REQUIRED_COLUMNS once the header is read, else null. */
  columns(): Set<number> | null {
    if (!this.idx) return null;
    const ix = this.idx;
    return new Set(REQUIRED_COLUMNS.map((c) => ix[c]));
  }

  finish(): FoldResult {
    if (this.error) return { ok: false, error: this.error };
    if (!this.idx) return { ok: false, error: "empty file: no header row" };
    const n = this.seen.size;
    const min = this.opts.minPoCount ?? MIN_PO_COUNT;
    if (n < min) return { ok: false, error: `truncated: ${n} orders < floor ${min}` };
    if (this.offMonth / n > MAX_OFF_MONTH_SHARE) {
      return {
        ok: false,
        error: `schema drift: ${this.offMonth}/${n} orders have FechaEnvio outside ${this.period}`,
      };
    }
    if (this.unparsed / n > MAX_UNPARSED_VALUE_SHARE) {
      return { ok: false, error: `schema drift: ${this.unparsed}/${n} unparseable CLP amounts` };
    }
    if (!(this.value > 0)) return { ok: false, error: "no positive CLP total" };
    return {
      ok: true,
      rows: this.rows,
      off_month: this.offMonth,
      unparsed_value: this.unparsed,
      fields: {
        po_count: n,
        po_value_clp_bn: round(this.value / 1e9, 3),
        direct_award_value_share_pct: round((100 * this.tdValue) / this.value, 2),
        direct_award_count_share_pct: round((100 * this.tdCount) / n, 2),
        compra_agil_count_share_pct: round((100 * this.agCount) / n, 2),
        framework_value_share_pct: round((100 * this.cmValue) / this.value, 2),
      },
    };
  }
}

/** Fold an already-decoded CSV text (tests, small inputs). */
export function foldOcCsvText(text: string, period: string, opts: FoldOptions = {}): FoldResult {
  const folder = new OcMonthFolder(period, opts);
  const p: SemicolonCsvParser = new SemicolonCsvParser((r) => {
    folder.row(r);
    if (p.keep === null) p.keep = folder.columns();
  });
  p.push(text);
  p.end();
  return folder.finish();
}

/**
 * Stream a single-member zip: parse the local header, raw-inflate the member
 * (bit-3 data descriptor, so sizes are unknown up front; the inflater stops at
 * the end of the deflate stream and ignores the central directory), decode
 * latin-1 and fold row by row. Nothing is buffered whole.
 */
export async function foldOcZipStream(
  chunks: AsyncIterable<Uint8Array>,
  period: string,
  opts: FoldOptions & { maxBytes?: number } = {},
): Promise<FoldResult> {
  const folder = new OcMonthFolder(period, opts);
  const parser: SemicolonCsvParser = new SemicolonCsvParser((r) => {
    folder.row(r);
    if (parser.keep === null) parser.keep = folder.columns();
  });
  const decoder = new TextDecoder("latin1");
  const inflater = createInflateRaw({ chunkSize: 1 << 20 });
  let inflateError: Error | null = null;
  let ended = false;
  inflater.on("data", (b: Buffer) => parser.push(decoder.decode(b, { stream: true })));
  const done = new Promise<void>((resolve) => {
    inflater.on("end", () => {
      ended = true;
      resolve();
    });
    inflater.on("error", (e) => {
      inflateError = e;
      resolve();
    });
  });

  let head = new Uint8Array(0);
  let headerDone = false;
  let bytes = 0;
  const maxBytes = opts.maxBytes ?? Infinity;
  try {
    for await (const chunk of chunks) {
      bytes += chunk.length;
      if (bytes > maxBytes) {
        inflater.destroy();
        return { ok: false, error: `byte cap: exceeded ${maxBytes} compressed bytes` };
      }
      let body = chunk;
      if (!headerDone) {
        const merged = new Uint8Array(head.length + chunk.length);
        merged.set(head);
        merged.set(chunk, head.length);
        head = merged;
        if (head.length < 30) continue;
        const dv = new DataView(head.buffer, head.byteOffset, head.byteLength);
        if (dv.getUint32(0, true) !== 0x04034b50) {
          inflater.destroy();
          return { ok: false, error: "not a zip: bad local-header signature" };
        }
        const method = dv.getUint16(8, true);
        if (method !== 8) {
          inflater.destroy();
          return { ok: false, error: `unexpected zip method ${method} (want 8 = deflate)` };
        }
        const start = 30 + dv.getUint16(26, true) + dv.getUint16(28, true);
        if (head.length < start) continue;
        headerDone = true;
        body = head.subarray(start);
        head = new Uint8Array(0);
      }
      if (inflateError || ended) break;
      if (!inflater.write(body)) {
        await new Promise<void>((r) => {
          const fin = () => {
            inflater.off("drain", fin);
            inflater.off("end", fin);
            inflater.off("error", fin);
            r();
          };
          inflater.once("drain", fin);
          inflater.once("end", fin);
          inflater.once("error", fin);
        });
      }
    }
  } catch (e) {
    inflater.destroy();
    return { ok: false, error: `stream error: ${(e as Error).message}` };
  }
  if (!headerDone) {
    inflater.destroy();
    return { ok: false, error: "short read: zip header incomplete" };
  }
  if (!ended && !inflateError) inflater.end();
  await done;
  if (inflateError) return { ok: false, error: `inflate: ${(inflateError as Error).message}` };
  parser.push(decoder.decode());
  parser.end();
  return folder.finish();
}

async function* bodyChunks(res: Response): AsyncIterable<Uint8Array> {
  if (!res.body) return;
  const reader = res.body.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      if (value) yield value;
    }
  } finally {
    reader.releaseLock();
  }
}

export interface MonthOutcome {
  period: string;
  url: string;
  observation?: ChilecompraOcObservation;
  error?: string;
  compressed_bytes?: number;
  rows?: number;
}

/** Fetch + fold one month. Never throws; a failure is an `error` string. */
export async function fetchChilecompraOcMonth(
  ym: YearMonth,
  budget: { maxBytes: number; timeoutMs: number } = {
    maxBytes: BUDGET.maxBytesPerFile,
    timeoutMs: BUDGET.timeoutMs,
  },
): Promise<MonthOutcome> {
  const url = chilecompraOcUrl(ym);
  const period = periodOf(ym);
  let res: Response;
  try {
    res = await fetch(url, {
      headers: { "User-Agent": BROWSER_UA },
      signal: AbortSignal.timeout(budget.timeoutMs),
    });
  } catch (e) {
    return { period, url, error: `fetch failed: ${(e as Error).message}` };
  }
  if (!res.ok) return { period, url, error: `HTTP ${res.status}` };
  const len = Number(res.headers.get("content-length") ?? "0");
  if (len > budget.maxBytes) {
    try {
      await res.body?.cancel();
    } catch {
      /* ignore */
    }
    return { period, url, error: `byte cap: content-length ${len} > ${budget.maxBytes}` };
  }
  const lastMod = res.headers.get("last-modified");
  const availableTs = lastMod && !Number.isNaN(Date.parse(lastMod))
    ? new Date(lastMod).toISOString()
    : new Date().toISOString();
  const r = await foldOcZipStream(bodyChunks(res), period, { maxBytes: budget.maxBytes });
  if (!r.ok) return { period, url, error: r.error, compressed_bytes: len };
  return {
    period,
    url,
    compressed_bytes: len,
    rows: r.rows,
    observation: {
      iso3: "CHL",
      period,
      observation_ts: periodToTs(period),
      available_ts: availableTs,
      source: CHILECOMPRA_OC_SOURCE,
      version: CHILECOMPRA_OC_VERSION,
      source_url: url,
      geo_method: CHILECOMPRA_OC_GEO_METHOD,
      ...r.fields,
    },
  };
}

function monthsFromEnv(): number {
  const raw = Number(process.env[CHILECOMPRA_OC_MONTHS_ENV] ?? "");
  if (Number.isInteger(raw) && raw >= 1 && raw <= 240) return raw;
  return CHILECOMPRA_OC_DEFAULT_MONTHS;
}

export async function runChilecompraOc(
  months: YearMonth[] = trailingCompleteMonths(new Date(), monthsFromEnv()),
): Promise<ChilecompraOcResult> {
  const t0 = Date.now();
  let used = 0;
  const observations: ChilecompraOcObservation[] = [];
  const errors: string[] = [];
  for (const ym of months) {
    if (Date.now() - t0 > BUDGET.deadlineMs) {
      console.warn(`[chilecompra-oc] deadline reached; ${periodOf(ym)} and later not fetched`);
      break;
    }
    if (used > BUDGET.maxBytesTotal) {
      console.warn(`[chilecompra-oc] global byte cap reached; ${periodOf(ym)} and later not fetched`);
      break;
    }
    const out = await fetchChilecompraOcMonth(ym);
    used += out.compressed_bytes ?? 0;
    if (out.observation) observations.push(out.observation);
    else {
      // Loud on purpose: an undocumented blob path drifting must be visible.
      console.error(`[chilecompra-oc] ${out.period} REJECTED (${out.url}): ${out.error}`);
      errors.push(`${out.period}: ${out.error}`);
    }
  }
  return {
    source: CHILECOMPRA_OC_SOURCE,
    observations,
    coverage_iso3: observations.length ? ["CHL"] : [],
    // Not `skipped`: nothing is key-gated here, an empty result is a failure.
    ...(observations.length ? {} : { skip_reason: errors.join("; ") || "no months requested" }),
  };
}

export const adapterChilecompraOc = {
  name: "ChileCompra purchase orders monthly (Datos Abiertos oc-da)",
  source: CHILECOMPRA_OC_SOURCE,
  run: () => runChilecompraOc(),
};

// Dry-run probe: `bun run scripts/sources/hf/chilecompra-oc-monthly.ts [--months=N]`
// Fetches and folds, prints the observations, writes nothing.
if (import.meta.main) {
  const arg = process.argv.find((a) => a.startsWith("--months="));
  const n = arg ? Number(arg.split("=")[1]) : CHILECOMPRA_OC_DEFAULT_MONTHS;
  const months = trailingCompleteMonths(new Date(), Number.isInteger(n) && n > 0 ? n : 1);
  const t0 = Date.now();
  const res = await runChilecompraOc(months);
  console.log(
    `[probe] ${adapterChilecompraOc.name}: ${res.observations.length}/${months.length} months, ` +
      `coverage=${res.coverage_iso3.join(",") || "none"}, ${((Date.now() - t0) / 1000).toFixed(1)}s` +
      (res.skip_reason ? `, reason=${res.skip_reason}` : ""),
  );
  for (const o of res.observations) console.log(JSON.stringify(o));
}
