/**
 * Tiny, consistent "analysis window" caption for charts — states the date /
 * year range being plotted so a reader always knows the period under analysis.
 * Pair with helpers in src/lib/chart-range.ts (formatYearRange / formatDateRange).
 *
 *   <ChartRange range={formatYearRange(series.map(p => p.year))} />
 *   <ChartRange range="2023–2026" prefix="ventana" />
 */
import { useT } from "@/i18n/I18nProvider";

export function ChartRange({
  range,
  prefix,
  className = "",
}: {
  range: string;
  prefix?: string;
  className?: string;
}) {
  const t = useT();
  if (!range) return null;
  return (
    <span
      className={`inline-flex items-center gap-1 font-mono text-[10px] text-[var(--ink-3)] whitespace-nowrap ${className}`}
      title={prefix ? `${prefix}: ${range}` : t("components-charts-ChartRange.period_analyzed_title", { range })}
    >
      <span aria-hidden>◷</span>
      {prefix ? <span className="uppercase tracking-wider">{prefix}</span> : null}
      <span className="tabular-nums">{range}</span>
    </span>
  );
}
