import { useLang, useT } from "@/i18n/I18nProvider";
import type { ProjectStatus } from "@/types/colombia";
import { STATUS_COLOR, formatCount, formatPct, statusLabelKey } from "./labels";

/**
 * The pipeline as one 4px strip: identificado → estructuración → contratación →
 * ejecución → entregado, each segment sized by how many works sit in it.
 *
 * It answers the only question worth asking about an emergency portfolio in its
 * first weeks — is anything actually moving, or is it all still on paper — and
 * it answers it before the reader has scrolled. The segments are a monotone
 * ordinal ramp, so "further right and darker" reads as "further along" without
 * a legend having to teach it.
 *
 * The strip follows the active filters. That is deliberate: filter to Chocó and
 * the strip shows Chocó's pipeline, not the country's.
 */
export function StatusStrip({
  distribution,
  total,
}: {
  distribution: readonly { status: ProjectStatus; count: number; pct: number }[];
  total: number;
}) {
  const t = useT();
  const { lang } = useLang();

  if (!total) {
    return <p className="text-xs text-[var(--ink-3)]">{t("colombia-f.table.empty")}</p>;
  }

  return (
    <div>
      <div className="flex h-1 gap-px bg-[var(--hairline)]">
        {distribution
          .filter((d) => d.count > 0)
          .map((d) => (
            <span
              key={d.status}
              style={{ width: `${d.pct}%`, backgroundColor: STATUS_COLOR[d.status] }}
              title={`${t(statusLabelKey(d.status))}: ${formatCount(d.count, lang)}` /* @traced-sim — fixture reconstruction portfolio (demo data) */}
            />
          ))}
      </div>
      <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
        {distribution.map((d) => (
          <li key={d.status} className="flex items-baseline gap-1.5">
            <span
              className="w-1.5 h-1.5 rounded-full shrink-0"
              style={{ backgroundColor: STATUS_COLOR[d.status] }}
              aria-hidden
            />
            <span className="text-[11px] text-[var(--ink-2)]">{t(statusLabelKey(d.status))}</span>
            <span className="font-mono text-[10px] text-[var(--ink)] tabular-nums">
              {formatCount(d.count, lang) /* @traced-sim — fixture reconstruction portfolio (demo data) */}
            </span>
            <span className="font-mono text-[9px] text-[var(--ink-3)] tabular-nums">
              {formatPct(d.pct, lang) /* @traced-sim — fixture reconstruction portfolio (demo data) */}%
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
