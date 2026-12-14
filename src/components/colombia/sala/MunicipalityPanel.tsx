import { useMemo } from "react";
import { SeverityDot } from "@/components/colombia/shared/SeverityDot";
import { useLang, useT } from "@/i18n/I18nProvider";
import type { AffectedZone, ColombiaAffectedDeptCode } from "@/types/colombia";
import { municipalitiesOf, splitZones, sumStat } from "./zone-model";

/**
 * Municipal drill-down for the department open on the map.
 *
 * Ordered by severity, then by distance to the epicenter, because that is the
 * order a response is planned in. The department total sits on top so a reader
 * can see immediately how much of it the listed municipalities account for —
 * the fixture's municipalities are the hardest-hit subset, not the full census,
 * and the header says so by simply showing both numbers.
 */
export function MunicipalityPanel({
  zones,
  deptCode,
  onSelect,
}: {
  zones: readonly AffectedZone[] | undefined;
  deptCode: ColombiaAffectedDeptCode | null;
  onSelect: (code: ColombiaAffectedDeptCode) => void;
}) {
  const t = useT();
  const { lang } = useLang();
  const num = useMemo(() => new Intl.NumberFormat(lang), [lang]);

  const departments = useMemo(() => splitZones(zones).departments, [zones]);
  const dept = departments.find((d) => d.dept_code === deptCode);
  const municipalities = useMemo(() => municipalitiesOf(zones, deptCode), [zones, deptCode]);

  if (!dept) {
    const worst = [...departments].sort((a, b) => b.severity - a.severity)[0];
    return (
      <div className="border border-[var(--hairline)] rounded-[2px] px-4 py-3">
        <div className="kicker text-[var(--ink-3)]">{t("colombia-a.munis.empty_title")}</div>
        <p className="mt-1 text-xs text-[var(--ink-3)] leading-relaxed">
          {t("colombia-a.munis.empty_body")}
        </p>
        {worst && (
          <button
            type="button"
            onClick={() => onSelect(worst.dept_code)}
            className="mt-2 px-2 py-0.5 text-[11px] font-mono rounded-[2px] border border-[var(--hairline)] text-[var(--ink-2)] hover:border-[var(--accent)]/40 hover:text-[var(--ink)] transition-colors"
          >
            {worst.dept_name}
          </button>
        )}
      </div>
    );
  }

  return (
    <section aria-live="polite">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="kicker text-[var(--accent)] truncate">
          {t("colombia-a.munis.title", { dept: dept.dept_name })}
        </h3>
        <span className="font-mono text-[10px] text-[var(--ink-3)] shrink-0">
          {t("colombia-a.map.municipality_count", { n: municipalities.length })}
        </span>
      </div>

      <div className="mt-2 border border-[var(--hairline)] rounded-[2px] px-2.5 py-2 bg-[var(--bg-soft)]">
        <div className="flex items-center justify-between gap-2">
          <span className="kicker text-[var(--ink-3)]">{t("colombia-a.munis.dept_total")}</span>
          <SeverityDot severity={dept.severity} withLabel />
        </div>
        <div className="mt-1 grid grid-cols-3 gap-2">
          <Cell label={t("colombia-a.munis.col_people")} value={dept.stats?.people_affected} num={num} />
          <Cell label={t("colombia-a.munis.col_homes")} value={dept.stats?.homes_destroyed} num={num} />
          <Cell label={t("colombia-a.munis.col_missing")} value={dept.stats?.missing} num={num} />
        </div>
      </div>

      <div className="mt-1.5 grid grid-cols-1 gap-1.5">
        {municipalities.map((m) => (
          <div
            key={m.municipality_code}
            className="border border-[var(--hairline)] hover:border-[var(--accent)]/60 hover:bg-[var(--paper-2)] transition-colors px-2.5 py-2 rounded-[2px]"
          >
            <div className="flex items-center justify-between gap-1">
              <span className="text-[13px] text-[var(--ink)] truncate">{m.municipality}</span>
              <span className="font-mono text-[10px] text-[var(--ink-3)] shrink-0">
                {m.municipality_code}
              </span>
            </div>
            <div className="mt-0.5 flex items-center gap-2">
              <SeverityDot severity={m.severity} withLabel />
              {m.epicentro_km != null && (
                <span className="font-mono text-[10px] text-[var(--ink-3)]">
                  {t("colombia-a.map.distance", {
                    km: new Intl.NumberFormat(lang, { maximumFractionDigits: 0 }).format( // @traced-axis — geometric distance derived from coordinates, not a published claim
                      m.epicentro_km,
                    ),
                  })}
                </span>
              )}
            </div>
            <div className="mt-1.5 grid grid-cols-3 gap-2 border-t border-[var(--hairline-2)] pt-1.5">
              <Cell label={t("colombia-a.munis.col_people")} value={m.stats?.people_affected} num={num} />
              <Cell label={t("colombia-a.munis.col_homes")} value={m.stats?.homes_destroyed} num={num} />
              <Cell label={t("colombia-a.munis.col_missing")} value={m.stats?.missing} num={num} />
            </div>
          </div>
        ))}
      </div>

      <p className="mt-2 font-mono text-[10px] text-[var(--ink-3)]">
        {t("colombia-a.munis.col_people")}:{" "}
        {num.format(sumStat(municipalities, "people_affected") ?? 0) /* @traced-sim — sum over fixture zone stats (demo reparto) */} /{" "}
        {num.format(dept.stats?.people_affected ?? 0) /* @traced-sim — fixture zone stats (demo reparto) */}
      </p>
    </section>
  );
}

function Cell({
  label,
  value,
  num,
}: {
  label: string;
  value: number | undefined;
  num: Intl.NumberFormat;
}) {
  return (
    <div>
      <div className="text-[9px] uppercase tracking-wider font-mono text-[var(--ink-3)] truncate">
        {label}
      </div>
      <div className="font-mono text-[11px] text-[var(--ink)] tabular-nums">
        {value == null ? "—" : num.format(value) /* @traced-sim — fixture zone stats (demo reparto) */}
      </div>
    </div>
  );
}
