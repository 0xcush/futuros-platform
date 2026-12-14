/**
 * Monthly family-remittance inflows, Central America + DOM, straight from the
 * four central banks that publish them keyless (probed live 2026-09-30).
 *
 *   GTM  Banguat  Cuadro 1 "Ingreso de Divisas por Remesas Familiares"  (US$ millones, 2002-01 →)
 *   SLV  BCR      serie 64 / variable 7607 "Ingresos mensuales de remesas familiares" (US$ millones, 1991-01 →)
 *   HND  BCH      "Remesas Familiares por País", column "Total Ingresos de Divisas" (miles de US$, 2018-01 →)
 *   DOM  BCRD     Remesas_6.xlsx "Total recibido por mes" (header says MILLONES, cells are raw US$)
 *
 * NIC · SKIPPED 2026-09-30. BCN remesas.xls was last saved 2025-05-29 (data to
 * 2025-04, 17 months stale) and its 2025 row ends in a YTD total, not May. The
 * HTML pages that would link a fresher file sit behind a ShieldSquare captcha.
 * Re-probe before adding; never backfill NIC from the annual nso/NIC.json.
 *
 * HND note: the BCH "Balanza Cambiaria" line "Transferencias Corrientes" is a
 * PROXY (remittances ≈ 97 %). We use the dedicated "Remesas Familiares por País"
 * file instead, which is the remittance series itself, so no proxy is shipped.
 *
 * Output: one HfObservation per (iso3, YYYY-MM) with `remittances_usd_m`
 * (US$ millions) and, when the same month a year earlier is also in the file,
 * `remittances_yoy_pct` (derived from the two published levels, never imputed).
 * `preliminary` mirrors the producer's own flag (SLV "(p)", DOM 2024-2026).
 *
 * Honesty: a dead endpoint yields zero rows for that geo, never a throw, never
 * a carried-forward value. A unit mismatch (value outside 1..10 000 US$ M per
 * month after scaling) drops the whole geo instead of shipping a 1000x error.
 */
import { BROWSER_UA } from "../lib";
import { downloadTemp, xlsxSheet, xlsxSheetNames } from "../xlsx";
import { type HfAdapter, type HfAdapterResult, type HfObservation, type HfSource, periodToTs } from "./types";

/**
 * Registered as "CA_REMITTANCES" in HF_SOURCES (see registration snippet).
 * The double cast only exists so this module compiles before the shared
 * types.ts edit lands; afterwards it is a no-op.
 */
export const CA_REMITTANCES_SOURCE: HfSource = "CA_REMITTANCES";

/** Extra metric fields this feed adds to HfObservation (mirrored in types.ts on registration). */
export interface RemittanceObservation extends HfObservation {
  remittances_usd_m: number;
  remittances_yoy_pct?: number;
  preliminary?: boolean;
}

export const REMIT_GEOS = ["GTM", "SLV", "HND", "DOM"] as const;
export type RemitGeo = (typeof REMIT_GEOS)[number];
export const REMIT_SKIPPED = { NIC: "BCN remesas.xls stale since 2025-05-29 (data to 2025-04); captcha blocks discovery" } as const;

// ── endpoints ────────────────────────────────────────────────────────────────
/** Banguat rolls the filename each year (remfam2002_2025 → remfam2002_2026). */
export function banguatUrl(year: number): string {
  return `https://banguat.gob.gt/sites/default/files/banguat/estaeco/remesas/remfam2002_${year}.xlsx`;
}
export const BCR_SERIES_URL = "https://estadisticas.bcr.gob.sv/serie/ingresos-mensuales-de-remesas-familiares";
export const BCR_LIVEWIRE_URL = "https://estadisticas.bcr.gob.sv/livewire/message/vista-serie";
export const BCH_REMESAS_URL =
  "https://www.bch.hn/operativos/INTL/Series%20pblicas/Remesas%20Familiares%20por%20Pa%C3%ADs.xlsx";
export const BCRD_REMESAS_URL =
  "https://cdn.bancentral.gov.do/documents/estadisticas/sector-externo/documents/Remesas_6.xlsx";

export const REMIT_VERSION: Record<RemitGeo, string> = {
  GTM: "banguat-remfam-cuadro1",
  SLV: "bcr-serie64-var7607",
  HND: "bch-remesas-por-pais-total",
  DOM: "bcrd-remesas6-total",
};

// ── pure parsers ─────────────────────────────────────────────────────────────
export interface MonthPoint { period: string; value: number; preliminary?: boolean }

const MONTHS: Record<string, number> = {
  enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6, julio: 7, agosto: 8,
  septiembre: 9, setiembre: 9, octubre: 10, noviembre: 11, diciembre: 12,
};

export function monthFromEs(label: string): number | null {
  const k = label.normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();
  return MONTHS[k] ?? null;
}

function num(raw: unknown): number | null {
  const s = String(raw ?? "").replace(/\s/g, "").replace(/,/g, "");
  if (!s) return null;
  const v = Number(s);
  return Number.isFinite(v) ? v : null;
}

const pad2 = (n: number) => String(n).padStart(2, "0");

/**
 * Wide "month rows × year columns" table (Banguat Cuadro 1, BCRD Remesas_6).
 * Finds the FIRST header row whose `labelCol` cell equals `headerLabel`, reads
 * the 12 month rows below it, and stops at the first non-month label (Total).
 * Blank cells are gaps, never zeros. `divisor` converts to US$ millions.
 */
export function parseWideMonthTable(
  grid: string[][],
  opts: { headerLabel: string; labelCol: number; divisor: number; preliminaryYears?: (y: number, rawHeader: string) => boolean },
): MonthPoint[] {
  const want = opts.headerLabel.toLowerCase();
  const h = grid.findIndex((r) => String(r?.[opts.labelCol] ?? "").trim().toLowerCase() === want);
  if (h < 0) return [];
  const header = grid[h] ?? [];
  const yearCols: Array<{ c: number; year: number; raw: string }> = [];
  header.forEach((cell, c) => {
    const m = String(cell ?? "").match(/^\s*((?:19|20)\d{2})\b/);
    if (m && c > opts.labelCol) yearCols.push({ c, year: +m[1], raw: String(cell) });
  });
  const out: MonthPoint[] = [];
  for (let r = h + 1; r < grid.length; r++) {
    const month = monthFromEs(String(grid[r]?.[opts.labelCol] ?? ""));
    if (month == null) break;
    for (const { c, year, raw } of yearCols) {
      const v = num(grid[r]?.[c]);
      if (v == null) continue;
      const p: MonthPoint = { period: `${year}-${pad2(month)}`, value: v / opts.divisor };
      if (opts.preliminaryYears?.(year, raw)) p.preliminary = true;
      out.push(p);
    }
  }
  return out.sort((a, b) => a.period.localeCompare(b.period));
}

/** Banguat Cuadro 1: col 1 = "Mes", values already US$ millions. */
export function parseBanguatGrid(grid: string[][]): MonthPoint[] {
  return parseWideMonthTable(grid, { headerLabel: "Mes", labelCol: 1, divisor: 1 });
}

/**
 * BCRD Remesas_6: col 0 = "PERIODOS". The banner says MILLONES DE US$ but the
 * cells are raw US$ (Aug 2026 = 1 116 267 570.98). Scale is detected from the
 * data, not the banner: a max cell above 1e5 means raw dollars.
 * Preliminary per the sheet's own footnote: 2024-2026 ("2024*").
 */
export function parseBcrdGrid(grid: string[][]): MonthPoint[] {
  const probe = parseWideMonthTable(grid, { headerLabel: "PERIODOS", labelCol: 0, divisor: 1 });
  if (!probe.length) return [];
  const max = Math.max(...probe.map((p) => p.value));
  const divisor = max > 1e5 ? 1e6 : 1;
  return parseWideMonthTable(grid, {
    headerLabel: "PERIODOS", labelCol: 0, divisor,
    preliminaryYears: (y, raw) => y >= 2024 || raw.includes("*"),
  });
}

/** Excel serial (1900 system) or ISO-ish date string → YYYY-MM. */
export function excelSerialToPeriod(raw: string): string | null {
  const s = String(raw ?? "").trim();
  if (/^\d{4}-\d{2}/.test(s)) return s.slice(0, 7);
  const n = Number(s);
  if (!Number.isFinite(n) || n < 20000 || n > 80000) return null;
  const d = new Date(Date.UTC(1899, 11, 30) + Math.round(n) * 86_400_000);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}`;
}

/** BCH "Remesas Familiares por País": long rows, "Fecha" + "Total Ingresos de Divisas" (miles US$). */
export function parseBchGrid(grid: string[][]): MonthPoint[] {
  const h = grid.findIndex((r) => String(r?.[0] ?? "").trim().toLowerCase() === "fecha");
  if (h < 0) return [];
  const totalCol = (grid[h] ?? []).findIndex((c) => /total\s+ingresos/i.test(String(c ?? "")));
  if (totalCol < 0) return [];
  const out: MonthPoint[] = [];
  for (let r = h + 1; r < grid.length; r++) {
    const period = excelSerialToPeriod(String(grid[r]?.[0] ?? ""));
    const v = num(grid[r]?.[totalCol]);
    if (!period || v == null) continue;
    out.push({ period, value: v / 1000 });
  }
  return out.sort((a, b) => a.period.localeCompare(b.period));
}

export interface BcrSeriesData {
  yearInicio?: string;
  yearFin?: string;
  limitePeriodo?: string;
  graficaPredefinida?: Array<{ name?: string; data?: Array<number | string | null> }>;
  fechas_unicas?: string[];
  unidadesCuadro?: string;
}

/**
 * BCR Livewire state (GET initial-data or POST response): `graficaPredefinida[0].data`
 * aligns with the FIRST data.length entries of `fechas_unicas` ("2026-8(p)").
 * The alignment is verified (consecutive months) or the whole payload is rejected.
 */
export function parseBcrSeries(d: BcrSeriesData | null | undefined): MonthPoint[] {
  const data = d?.graficaPredefinida?.[0]?.data;
  const fechas = d?.fechas_unicas;
  if (!Array.isArray(data) || !Array.isArray(fechas) || !data.length || fechas.length < data.length) return [];
  if (d?.unidadesCuadro && !/millones/i.test(d.unidadesCuadro)) return [];
  const out: MonthPoint[] = [];
  let prev: number | null = null;
  for (let i = 0; i < data.length; i++) {
    const m = String(fechas[i]).match(/^(\d{4})-(\d{1,2})(\(p\))?$/);
    if (!m) return [];
    const idx = +m[1] * 12 + (+m[2] - 1);
    if (prev != null && idx !== prev + 1) return []; // misaligned → reject, never guess
    prev = idx;
    const v = num(data[i]);
    if (v == null) continue;
    const p: MonthPoint = { period: `${m[1]}-${pad2(+m[2])}`, value: v };
    if (m[3]) p.preliminary = true;
    out.push(p);
  }
  return out;
}

/** Pull the `vista-serie` component state out of the server-rendered page. */
export function bcrInitialComponent(html: string): { fingerprint: unknown; serverMemo: { data: BcrSeriesData } } | null {
  for (const m of html.matchAll(/wire:initial-data="([^"]*)"/g)) {
    try {
      const j = JSON.parse(decodeEntities(m[1]));
      if (j?.fingerprint?.name === "vista-serie") return j;
    } catch { /* next */ }
  }
  return null;
}

function decodeEntities(s: string): string {
  return s.replace(/&quot;/g, '"').replace(/&#039;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
}

/** Plausible monthly inflow band (US$ millions). Outside it = unit error → drop the geo. */
export function unitsPlausible(points: MonthPoint[]): boolean {
  return points.length > 0 && points.every((p) => p.value >= 1 && p.value <= 10_000);
}

const round = (v: number, dp: number) => Math.round(v * 10 ** dp) / 10 ** dp;

/** Levels → observations; YoY only where month-12 is itself a published level. */
export function toObservations(
  iso3: RemitGeo, points: MonthPoint[], sourceUrl: string, availableTs: string,
): RemittanceObservation[] {
  const byPeriod = new Map(points.map((p) => [p.period, p]));
  return points.map((p) => {
    const [y, m] = p.period.split("-");
    const prior = byPeriod.get(`${+y - 1}-${m}`);
    const o: RemittanceObservation = {
      iso3,
      period: p.period,
      observation_ts: periodToTs(p.period),
      available_ts: availableTs,
      source: CA_REMITTANCES_SOURCE,
      version: REMIT_VERSION[iso3],
      source_url: sourceUrl,
      remittances_usd_m: round(p.value, 2),
    };
    if (prior && prior.value > 0) o.remittances_yoy_pct = round((p.value / prior.value - 1) * 100, 2);
    if (p.preliminary) o.preliminary = true;
    return o;
  });
}

// ── fetchers (never throw) ───────────────────────────────────────────────────
/** Per-file download budget: these workbooks are < 200 KB, so 60 s means the host is hung. */
export const REMIT_DOWNLOAD_TIMEOUT_MS = 60_000;

async function gridFrom(url: string, sheetPick: (names: string[]) => string | undefined): Promise<string[][] | null> {
  const f = await Promise.race([
    downloadTemp(url, "xlsx"),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), REMIT_DOWNLOAD_TIMEOUT_MS).unref?.()),
  ]);
  if (!f) return null;
  const name = sheetPick(xlsxSheetNames(f));
  return name ? xlsxSheet(f, name) : null;
}

export async function fetchGtm(now = new Date()): Promise<{ points: MonthPoint[]; url: string } | null> {
  const y = now.getUTCFullYear();
  for (const year of [y, y - 1]) {
    const url = banguatUrl(year);
    const grid = await gridFrom(url, (n) => n[0]);
    const points = grid ? parseBanguatGrid(grid) : [];
    if (points.length) return { points, url };
  }
  return null;
}

export async function fetchDom(): Promise<{ points: MonthPoint[]; url: string } | null> {
  const grid = await gridFrom(BCRD_REMESAS_URL, (n) => n.find((s) => /total/i.test(s)) ?? n[0]);
  const points = grid ? parseBcrdGrid(grid) : [];
  return points.length ? { points, url: BCRD_REMESAS_URL } : null;
}

export async function fetchHnd(): Promise<{ points: MonthPoint[]; url: string } | null> {
  const grid = await gridFrom(BCH_REMESAS_URL, (n) => n.find((s) => /datos/i.test(s)) ?? n[0]);
  const points = grid ? parseBchGrid(grid) : [];
  return points.length ? { points, url: BCH_REMESAS_URL } : null;
}

/**
 * Range for the Livewire "filtrar" replay, taken from the page's own state.
 * The server returns an empty chart if nFin runs past `limitePeriodo` in the
 * final year, so the end is pinned to what the page says is published, with
 * the newest inline month as fallback.
 */
export function bcrRange(d: BcrSeriesData | undefined, inline: MonthPoint[]): { y0: string; y1: string; n1: string } | null {
  const last = inline[inline.length - 1]?.period;
  const y1 = d?.yearFin && /^\d{4}$/.test(d.yearFin) ? d.yearFin : last?.slice(0, 4);
  const n1 = d?.limitePeriodo && /^\d{1,2}$/.test(d.limitePeriodo) ? d.limitePeriodo.padStart(2, "0") : last?.slice(5, 7);
  const y0 = d?.yearInicio && /^\d{4}$/.test(d.yearInicio) ? d.yearInicio : "2000";
  if (!y1 || !n1) return null;
  return { y0, y1, n1 };
}

/**
 * BCR: GET the page (13 months inline). Then replay the page's own Livewire
 * "filtrar" action over the published range to get the full history (1991 →).
 * Keyless: only the session cookie + CSRF token the GET hands out. If the POST
 * fails, the 13 inline months still ship.
 */
export async function fetchSlv(): Promise<{ points: MonthPoint[]; url: string } | null> {
  let html = "";
  let cookie = "";
  try {
    const res = await fetch(BCR_SERIES_URL, { headers: { "User-Agent": BROWSER_UA }, signal: AbortSignal.timeout(60_000) });
    if (!res.ok) return null;
    html = await res.text();
    const sc = (res.headers as unknown as { getSetCookie?: () => string[] }).getSetCookie?.() ?? [];
    cookie = sc.map((c) => c.split(";")[0]).join("; ");
  } catch { return null; }
  const comp = bcrInitialComponent(html);
  if (!comp) return null;
  let points = parseBcrSeries(comp.serverMemo?.data);
  const token = html.match(/name="csrf-token" content="([^"]+)"/)?.[1];
  const range = bcrRange(comp.serverMemo?.data, points);
  if (token && range) {
    const rid = () => Math.random().toString(36).slice(2, 6);
    const sync = (name: string, value: string) => ({ type: "syncInput", payload: { id: rid(), name, value } });
    const body = {
      fingerprint: comp.fingerprint,
      serverMemo: comp.serverMemo,
      updates: [
        sync("yInicio", range.y0), sync("nInicio", "01"),
        sync("yFin", range.y1), sync("nFin", range.n1),
        { type: "callMethod", payload: { id: rid(), method: "filtrar", params: [] } },
      ],
    };
    try {
      const res = await fetch(BCR_LIVEWIRE_URL, {
        method: "POST",
        headers: {
          "User-Agent": BROWSER_UA, "Content-Type": "application/json", Accept: "text/html, application/xhtml+xml",
          "X-CSRF-TOKEN": token, "X-Livewire": "true", Referer: BCR_SERIES_URL, Cookie: cookie,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(90_000),
      });
      if (res.ok) {
        const j = (await res.json()) as { serverMemo?: { data?: BcrSeriesData } };
        const full = parseBcrSeries(j?.serverMemo?.data);
        if (full.length > points.length) points = full;
      } else console.warn(`  [remittances] SLV livewire ${res.status} · inline 13 months only`);
    } catch (e) {
      console.warn(`  [remittances] SLV livewire failed (${(e as Error).message}) · inline 13 months only`);
    }
  }
  return points.length ? { points, url: BCR_SERIES_URL } : null;
}

const FETCHERS: Record<RemitGeo, () => Promise<{ points: MonthPoint[]; url: string } | null>> = {
  GTM: () => fetchGtm(),
  SLV: () => fetchSlv(),
  HND: () => fetchHnd(),
  DOM: () => fetchDom(),
};

export const adapterCaRemittances: HfAdapter = {
  name: "Central-bank monthly remittances (GTM/SLV/HND/DOM)",
  source: CA_REMITTANCES_SOURCE,
  run: async (): Promise<HfAdapterResult> => {
    const availableTs = new Date().toISOString();
    const observations: RemittanceObservation[] = [];
    for (const iso of REMIT_GEOS) {
      let got: Awaited<ReturnType<(typeof FETCHERS)[RemitGeo]>> = null;
      try { got = await FETCHERS[iso](); } catch (e) { console.warn(`  [remittances] ${iso} dead: ${(e as Error).message}`); }
      if (!got) { console.warn(`  [remittances] ${iso} · no rows (endpoint dead or layout changed)`); continue; }
      if (!unitsPlausible(got.points)) {
        console.warn(`  [remittances] ${iso} · values outside 1..10000 US$ M, unit change suspected · geo dropped`);
        continue;
      }
      observations.push(...toObservations(iso, got.points, got.url, availableTs));
      const last = got.points[got.points.length - 1];
      console.log(`  [remittances] ${iso} ${got.points.length} months ${got.points[0].period}..${last.period} (last ${last.value.toFixed(2)} US$ M)`);
    }
    const coverage = [...new Set(observations.map((o) => o.iso3))].sort();
    return { source: CA_REMITTANCES_SOURCE, observations, coverage_iso3: coverage };
  },
};
