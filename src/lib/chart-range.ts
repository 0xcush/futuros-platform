// Helpers for the "analysis window" caption every chart should carry — the
// span of dates/years the chart is actually plotting. Pure, locale-free
// (returns "2014–2024"); presentation lives in components/charts/ChartRange.

export function yearExtent(years: number[]): [number, number] | null {
  const ys = years.filter((y) => Number.isFinite(y));
  if (!ys.length) return null;
  return [Math.min(...ys), Math.max(...ys)];
}

/** "2014–2024" · single year → "2024" · empty → "". */
export function formatYearRange(years: number[]): string {
  const e = yearExtent(years);
  if (!e) return "";
  return e[0] === e[1] ? `${e[0]}` : `${e[0]}–${e[1]}`;
}

/** Pull a 4-digit year out of a number or ISO-ish date string. NaN if none. */
export function yearOf(v: string | number | null | undefined): number {
  if (v == null) return NaN;
  if (typeof v === "number") return v;
  const m = /(\d{4})/.exec(v);
  return m ? Number(m[1]) : NaN;
}

/** Range from a mix of years and ISO date strings → "2023–2026". */
export function formatDateRange(values: (string | number | null | undefined)[]): string {
  return formatYearRange(values.map(yearOf));
}
