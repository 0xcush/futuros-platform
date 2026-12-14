import { useMemo, useState } from "react";
import { ScrollableX } from "@/components/ui/ScrollableX";
import { useLang, useT } from "@/i18n/I18nProvider";
import { countryName, paramName } from "@/lib/localize-geo";
import { isStale } from "@/lib/vintage";
import {
  fmtCell,
  fmtDelta,
  toneOf,
  type CompareGrid,
  type CompareScale,
  type Direction,
  type MedianCell,
  type RankGrid,
} from "./compare-model";

interface Props {
  isoList: string[];                                       // selected countries
  paramSlugs: string[];                                    // the 10 ejes
  scale: CompareScale;                                     // índice 0–100 or primary observation
  paramUnits: Record<string, string>;                      // unit of the primary observation
  directions: Record<string, Direction>;                   // good direction, as the series declares it
  values: CompareGrid;                                     // latest observation + its year
  scores: CompareGrid;                                     // 0–100 goalpost índice + its year
  ranks: RankGrid;                                         // standing across all 25, on the active scale
  includeMedian: boolean;
  medians: Record<string, MedianCell>;                     // regional median + n, on the active scale
}

/**
 * Sortable comparison table — rows = ejes, columns = selected countries.
 *
 * Reading a country ACROSS the rows only works on the índice, because the raw
 * rows are años / USD / /100k / Gini / z-score. Whichever scale is
 * active, every cell carries the other one in its tooltip, its standing in the
 * region, and the year the figure refers to — the table used to publish 2006 and
 * 2025 figures side by side with no signal at all.
 *
 * Labels are resolved through `paramName`, never re-declared here.
 */
export function CompareTable({
  isoList,
  paramSlugs,
  scale,
  paramUnits,
  directions,
  values,
  scores,
  ranks,
  includeMedian,
  medians,
}: Props) {
  const t = useT();
  const { lang } = useLang();
  const [sortBy, setSortBy] = useState<{ iso: string; dir: "asc" | "desc" } | null>(null);

  const active = scale === "index" ? scores : values;
  const alt = scale === "index" ? values : scores;

  const rows = useMemo(() => {
    if (!sortBy) return paramSlugs;
    const dir = sortBy.dir === "asc" ? 1 : -1;
    return [...paramSlugs].sort((a, b) => {
      const va = active[a]?.[sortBy.iso]?.value;
      const vb = active[b]?.[sortBy.iso]?.value;
      if (va == null && vb == null) return 0;
      if (va == null) return 1;       // nulls last
      if (vb == null) return -1;
      return (va - vb) * dir;
    });
  }, [paramSlugs, active, sortBy]);

  // The vintages actually on screen, so the method note states a range instead of
  // implying every figure shares one year.
  const yearsLabel = useMemo(() => {
    const ys: number[] = [];
    for (const p of paramSlugs) {
      for (const iso of isoList) {
        const y = active[p]?.[iso]?.year;
        if (y != null) ys.push(y);
      }
    }
    if (!ys.length) return "";
    const min = Math.min(...ys);
    const max = Math.max(...ys);
    return min === max ? String(min) : `${min}–${max}`;
  }, [paramSlugs, isoList, active]);

  const toggleSort = (iso: string) => {
    if (!sortBy || sortBy.iso !== iso) {
      setSortBy({ iso, dir: "desc" });
    } else if (sortBy.dir === "desc") {
      setSortBy({ iso, dir: "asc" });
    } else {
      setSortBy(null);
    }
  };

  /** The same figure on the other scale, for the cell tooltip — nothing is hidden by the toggle. */
  const altLabel = (p: string, iso: string) => {
    const cell = alt[p]?.[iso];
    if (!cell || cell.value == null) return undefined;
    const unit = scale === "index" ? (paramUnits[p] ?? "") : "";
    const shown = fmtCell(cell.value, scale === "index" ? "value" : "index", unit);
    const suffix = cell.year != null ? ` · ${cell.year}` : "";
    return scale === "index"
      ? `${shown}${unit && unit !== "USD" && unit !== "%" ? ` ${unit}` : ""}${suffix}`
      : `${t("components-compare-CompareTable.index_unit")}: ${shown}${suffix}`;
  };

  return (
    <div className="space-y-2">
      <ScrollableX bleed>
        <table className="w-full min-w-[640px] text-xs border-2 border-[var(--hairline)] bg-[var(--paper)]">
          <thead>
            <tr className="bg-[var(--paper-2)]">
              <th
                className="text-left p-2 border-b-2 border-[var(--hairline)] font-mono uppercase tracking-wider text-[10px] text-[var(--ink-3)] w-[120px] sm:w-[160px] cursor-pointer hover:text-[var(--ink)] sticky left-0 z-[1] bg-[var(--paper-2)]"
                onClick={() => setSortBy(null)}
                title={t("components-compare-CompareTable.reset_order_title")}
              >
                {t("components-compare-CompareTable.parameter_header")}
              </th>
              {isoList.map((iso) => {
                const isSorted = sortBy?.iso === iso;
                return (
                  <th
                    key={iso}
                    className={`text-left p-2 border-b-2 border-[var(--hairline)] font-mono uppercase tracking-wider text-[10px] cursor-pointer hover:text-[var(--accent)] ${isSorted ? "text-[var(--accent)]" : "text-[var(--accent-2)]"}`}
                    onClick={() => toggleSort(iso)}
                  >
                    {countryName(iso, lang) || iso}
                    {isSorted && (
                      <span className="ml-1 text-[var(--ink-3)]">{sortBy.dir === "desc" ? "↓" : "↑"}</span>
                    )}
                  </th>
                );
              })}
              {includeMedian && (
                <th className="text-left p-2 border-b-2 border-[var(--hairline)] font-mono uppercase tracking-wider text-[10px] text-[var(--ink-3)]">
                  {t("components-compare-CompareTable.latam_median_header")}
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => {
              const unit = paramUnits[p] ?? "";
              const rowValues = isoList.map((iso) => active[p]?.[iso]?.value);
              const med = medians[p];
              return (
                <tr key={p} className="border-b border-[var(--hairline)]">
                  <td className="p-2 text-[var(--ink-2)] align-top sticky left-0 z-[1] bg-[var(--paper)]">
                    <div>{paramName(p, lang)}</div>
                    <div className="text-[10px] text-[var(--ink-4)] font-mono mt-0.5">
                      {scale === "index" ? t("components-compare-CompareTable.index_unit") : unit}
                    </div>
                  </td>
                  {isoList.map((iso) => {
                    const cell = active[p]?.[iso];
                    const tone = toneOf(cell?.value, rowValues, scale, directions[p] ?? "up");
                    const rank = ranks[p]?.[iso];
                    const stale = scale === "value" && isStale(cell?.year);
                    return (
                      <td
                        key={iso}
                        className="p-2 font-mono align-top"
                        title={altLabel(p, iso)}
                      >
                        <div className={tone === "good" ? "text-[var(--accent)]" : tone === "bad" ? "text-[var(--warn)]" : ""}>
                          {fmtCell(cell?.value, scale, unit)}
                        </div>
                        <div className="text-[10px] mt-0.5 flex items-baseline gap-1.5">
                          {rank && (
                            <span className="text-[var(--ink-4)]">#{rank.rank}/{rank.of}</span>
                          )}
                          {/* The índice is recomputed for every country in the same
                              year, so its vintage belongs in the note, not in 80 cells. */}
                          {scale === "value" && cell?.year != null && (
                            <span className={stale ? "text-[var(--warn)]" : "text-[var(--ink-4)]"}>
                              {cell.year}
                            </span>
                          )}
                          {includeMedian && med?.value != null && cell?.value != null && (
                            <span className="text-[var(--ink-4)]">
                              {fmtDelta(cell.value, med.value, scale, unit)}
                            </span>
                          )}
                        </div>
                      </td>
                    );
                  })}
                  {includeMedian && (
                    <td className="p-2 font-mono text-[var(--ink-3)] align-top">
                      <div>{fmtCell(med?.value, scale, unit)}</div>
                      <div className="text-[10px] text-[var(--ink-4)] mt-0.5">n={med?.n ?? 0}</div>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </ScrollableX>

      <p className="text-[10px] leading-relaxed text-[var(--ink-4)] max-w-[820px]">
        {scale === "index"
          ? t("components-compare-CompareTable.method_index", { years: yearsLabel })
          : t("components-compare-CompareTable.method_value", { years: yearsLabel })}
        {" "}
        {t("components-compare-CompareTable.method_median_vs_atlas")}
      </p>
    </div>
  );
}
