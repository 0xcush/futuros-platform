/**
 * math.ts — the arithmetic of the international-response section, kept pure so
 * the tests can hold it down.
 *
 * Two disciplines enforced here rather than in prose:
 *
 *   1. **No bare numbers.** An amount only becomes a base-unit quantity through
 *      its declared scale (`millones` = 1e6, `miles` = 1e3). A row missing its
 *      unit yields `null`, never a guess.
 *   2. **No invented exchange rates.** COP→USD conversion takes the TRM rate as
 *      an argument — the certified rate baked in `real/trm.json` — and returns
 *      `null` on a missing/invalid rate instead of falling back to a constant.
 *      Currencies never silently merge: totals are reported per currency.
 */

import type { PledgeCurrency, PledgeRow, PledgeStatus } from "@/types/colombia-pledges";

/** Display (and iteration) order of the honesty split. */
export const STATUS_ORDER: readonly PledgeStatus[] = ["ofrecido", "confirmado", "desembolsado", "denegado"];

/** Monetary scale words → multiplier into base currency units. */
export const MONETARY_SCALE: Readonly<Record<string, number>> = {
  unidades: 1,
  miles: 1e3,
  millones: 1e6,
};

export function isMonetary(row: Pick<PledgeRow, "type">): boolean {
  return row.type === "credito" || row.type === "donacion";
}

/**
 * A monetary row's amount in base currency units (pesos, dollars, euros).
 * `null` for in-kind rows, unquantified rows, and rows with an unknown scale.
 */
export function amountBase(row: PledgeRow): number | null {
  if (!isMonetary(row) || row.amount === null || row.currency === null || row.unit === null) return null;
  const scale = MONETARY_SCALE[row.unit];
  if (scale === undefined) return null;
  return row.amount * scale;
}

export type MonetaryTotals = Partial<Record<PledgeCurrency, number>>;
export type StatusTotals = Record<PledgeStatus, MonetaryTotals>;

/**
 * Monetary totals per status, per currency, in base units. The headline of the
 * section: ofrecido vs confirmado vs desembolsado are different claims and are
 * never added together.
 */
export function totalsByStatus(rows: readonly PledgeRow[]): StatusTotals {
  const out: StatusTotals = { ofrecido: {}, confirmado: {}, desembolsado: {}, denegado: {} };
  for (const row of rows) {
    const base = amountBase(row);
    if (base === null || row.currency === null) continue;
    const bucket = out[row.status];
    bucket[row.currency] = (bucket[row.currency] ?? 0) + base;
  }
  return out;
}

/** Quantified in-kind totals per status, keyed by physical unit (toneladas, rescatistas…). */
export function inKindByStatus(rows: readonly PledgeRow[]): Record<PledgeStatus, Partial<Record<string, number>>> {
  const out: Record<PledgeStatus, Partial<Record<string, number>>> = {
    ofrecido: {},
    confirmado: {},
    desembolsado: {},
    denegado: {},
  };
  for (const row of rows) {
    if (isMonetary(row) || row.amount === null || row.unit === null) continue;
    const bucket = out[row.status];
    bucket[row.unit] = (bucket[row.unit] ?? 0) + row.amount;
  }
  return out;
}

/** Rows pledged without a figure (a DART team, a mapping activation, a delegation). */
export function unquantified(rows: readonly PledgeRow[], status?: PledgeStatus): PledgeRow[] {
  return rows.filter((r) => r.amount === null && (status === undefined || r.status === status));
}

/**
 * COP base units → USD base units at the given certified TRM rate.
 * `null` when the rate is absent or non-positive — the caller renders the gap.
 */
export function copToUsd(copBase: number, copPerUsd: number | null | undefined): number | null {
  if (copPerUsd == null || !Number.isFinite(copPerUsd) || copPerUsd <= 0) return null;
  return copBase / copPerUsd;
}

/**
 * Compact money label in the row's own scale, e.g. `USD 200 M` / `EUR 100 k` /
 * `COP 8.817 M`. Locale-aware digits; the currency code stays a code — this is
 * a data table, not a price tag.
 */
export function formatPledgeAmount(row: PledgeRow, locale: string): string | null {
  if (row.amount === null) return null;
  const digits = Number.isInteger(row.amount) ? 0 : 1;
  const n = new Intl.NumberFormat(locale, { maximumFractionDigits: digits }).format(row.amount);
  const scale = row.unit === "millones" ? " M" : row.unit === "miles" ? " k" : "";
  if (row.currency) return `${row.currency} ${n}${scale}`;
  // In-kind: physical unit spelled out by the caller via i18n; here just the figure.
  return `${n}`;
}

/** Base currency units → a compact `USD 501,2 M` style label. One decimal kept
 *  at every magnitude: at this table's scale 0.2 M is USD 200.000 — real money
 *  that rounding away would misreport. */
export function formatBaseInMillions(base: number, currency: PledgeCurrency, locale: string): string {
  const millions = base / 1e6;
  const n = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(millions);
  return `${currency} ${n} M`;
}
