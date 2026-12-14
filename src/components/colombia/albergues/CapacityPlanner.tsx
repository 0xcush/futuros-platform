import { useMemo, useState } from "react";
import type { AffectedZone, Shelter } from "@/types/colombia";
import { useT } from "@/i18n/I18nProvider";
import { Traced } from "@/components/Traced";
import { SeverityDot } from "@/components/colombia/shared/SeverityDot";
import { Bar, FilterPill, useNum } from "@/components/colombia/personas/atoms";
import { capacityGaps } from "./capacity";

/**
 * «¿Dónde abre el próximo albergue?»
 *
 * The one recommendation on this surface, and the only place it is allowed to
 * make one. A ranked list of municipalities by how many displaced people the
 * local shelter network cannot take tonight, with the subtraction printed above
 * the table so the ranking can be checked by hand.
 *
 * The national damage counters are real and cited; the split of those counters
 * across municipalities is a demo allocation, which is why the page carries a
 * demo banner and the per-row numbers wear no citation. That distinction is the
 * entire provenance argument, so it is stated on the page rather than buried
 * here.
 */

const TOP_N = 8;

export function CapacityPlanner({
  zones,
  shelters,
}: {
  zones: AffectedZone[];
  shelters: Shelter[];
}) {
  const t = useT();
  const num = useNum();
  const [showAll, setShowAll] = useState(false);
  const gaps = useMemo(() => capacityGaps(zones, shelters), [zones, shelters]);
  const rows = showAll ? gaps : gaps.slice(0, TOP_N);

  const withoutShelters = gaps.filter((g) => g.no_shelters);
  const totalDeficit = gaps.reduce((s, g) => s + Math.max(0, g.deficit), 0);

  return (
    <section className="border border-[var(--hairline)] rounded-[2px] bg-[var(--paper)] min-w-0">
      <div className="px-5 py-4 border-b border-[var(--hairline-2)]">
        <div className="kicker">{t("colombia.d.alb.planner.title")}</div>
        <p className="text-xs text-[var(--ink-2)] mt-1.5 leading-relaxed max-w-[72ch]">
          {t("colombia.d.alb.planner.intro")}
        </p>

        <div className="mt-3 border border-[var(--hairline-2)] rounded-[2px] bg-[var(--bg-3)] px-3 py-2">
          <code className="block font-mono text-[10px] text-[var(--ink-2)] leading-relaxed whitespace-pre-wrap">
            {t("colombia.d.alb.planner.formula")}
          </code>
        </div>

        <div className="flex flex-wrap items-center gap-4 mt-3">
          <div>
            <div className="text-[9px] uppercase tracking-wider font-mono text-[var(--ink-3)]">
              {t("colombia.d.alb.planner.national_destroyed")}
            </div>
            <div className="font-mono text-sm text-[var(--ink)] tabular-nums mt-0.5">
              <Traced cite="col-ungrd-balance-2026-08-12" display="11.347" strict />
            </div>
          </div>
          <span className="w-px h-8 bg-[var(--hairline)]" aria-hidden />
          <div>
            <div className="text-[9px] uppercase tracking-wider font-mono text-[var(--ink-3)]">
              {t("colombia.d.alb.planner.total_deficit")}
            </div>
            <div className="font-mono text-sm text-[var(--warn)] tabular-nums mt-0.5">
              {num(totalDeficit)}
            </div>
          </div>
          <span className="w-px h-8 bg-[var(--hairline)]" aria-hidden />
          <div>
            <div className="text-[9px] uppercase tracking-wider font-mono text-[var(--ink-3)]">
              {t("colombia.d.alb.planner.no_shelters")}
            </div>
            <div className="font-mono text-sm text-[var(--bad)] tabular-nums mt-0.5">
              {withoutShelters.length}
            </div>
            <div className="font-mono text-[9px] text-[var(--ink-3)] mt-0.5">
              {withoutShelters.map((g) => g.municipality).join(" · ") || "—"}
            </div>
          </div>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse min-w-[720px]">
          <thead>
            <tr className="text-[9px] uppercase tracking-wider font-mono text-[var(--ink-3)]">
              <th className="px-4 py-2 font-normal">{t("colombia.d.alb.planner.col.municipality")}</th>
              <th className="px-4 py-2 font-normal">{t("colombia.d.alb.planner.col.destroyed")}</th>
              <th className="px-4 py-2 font-normal">{t("colombia.d.alb.planner.col.demand")}</th>
              <th className="px-4 py-2 font-normal">{t("colombia.d.alb.planner.col.free")}</th>
              <th className="px-4 py-2 font-normal">{t("colombia.d.alb.planner.col.coverage")}</th>
              <th className="px-4 py-2 font-normal">{t("colombia.d.alb.planner.col.deficit")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((g, i) => (
              <tr key={g.municipality_code} className="border-t border-[var(--hairline-2)]">
                <td className="px-4 py-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[10px] text-[var(--ink-3)] tabular-nums w-4">
                      {i + 1}
                    </span>
                    <SeverityDot severity={g.severity} />
                    <span className="text-[13px] text-[var(--ink)]">{g.municipality}</span>
                  </div>
                  <div className="kicker text-[var(--ink-3)] ml-10">
                    {g.dept_name} · {g.municipality_code}
                    {g.no_shelters && (
                      <span className="text-[var(--bad)]"> · {t("colombia.d.alb.planner.badge_none")}</span>
                    )}
                  </div>
                </td>
                <td className="px-4 py-2 font-mono text-xs text-[var(--ink-2)] tabular-nums">
                  {num(g.homes_destroyed)}
                </td>
                <td className="px-4 py-2 font-mono text-xs text-[var(--ink)] tabular-nums">
                  {num(g.demand)}
                  <span className="block text-[9px] text-[var(--ink-3)]">
                    ×{g.people_per_home.toFixed(2)}
                  </span>
                </td>
                <td className="px-4 py-2 font-mono text-xs text-[var(--ink-2)] tabular-nums">
                  {num(g.free_places)}
                  <span className="block text-[9px] text-[var(--ink-3)]">
                    {t("colombia.d.alb.planner.of_shelters", { n: g.shelters })}
                  </span>
                </td>
                <td className="px-4 py-2 min-w-[110px]">
                  <span className="font-mono text-xs text-[var(--ink-2)] tabular-nums">
                    {g.coverage_pct.toFixed(1)}%
                  </span>
                  <Bar pct={g.coverage_pct} tone={g.coverage_pct < 10 ? "bad" : "warn"} className="mt-1" />
                </td>
                <td className="px-4 py-2 font-mono text-xs text-[var(--warn)] tabular-nums">
                  {num(g.deficit)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="px-4 py-3 border-t border-[var(--hairline-2)] flex flex-wrap items-center gap-3">
        <FilterPill active={showAll} onClick={() => setShowAll((s) => !s)}>
          {showAll
            ? t("colombia.d.alb.planner.show_top", { n: TOP_N })
            : t("colombia.d.alb.planner.show_all", { n: gaps.length })}
        </FilterPill>
        <p className="text-xs text-[var(--ink-3)] leading-relaxed max-w-[68ch]">
          {t("colombia.d.alb.planner.note")}
        </p>
      </div>
    </section>
  );
}
