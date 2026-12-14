import { useEffect, useRef } from "react";
import * as d3 from "d3";
import { useLang, useT } from "@/i18n/I18nProvider";
import { countryName, paramAbbrev } from "@/lib/localize-geo";
import type { CompareScale } from "./compare-model";

interface Props {
  isoList: string[];
  paramSlugs: string[];
  scale: CompareScale;
  // Already-normalized 0..1 values per (eje, iso). Pre-computed by the parent so
  // every panel in the grid shares one normalization — see the caption below,
  // which states which one is in force.
  normalized: Record<string, Record<string, number | null>>;
  includeMedian: boolean;
  latamMedianNormalized: Record<string, number | null>;
}

/**
 * Side-by-side radars. One panel per country in `isoList`, plus an optional
 * LATAM median panel. All radars share the same 10 axes (canonical eje order)
 * and the same 0..1 normalization, so panels are visually comparable.
 *
 * Vertex labels come from `paramAbbrev` — the one-word chip form of the eje —
 * so a vertex never re-declares a label of its own.
 */
export function CompareRadar({
  isoList,
  paramSlugs,
  scale,
  normalized,
  includeMedian,
  latamMedianNormalized,
}: Props) {
  const { lang } = useLang();
  const t = useT();
  const ids = includeMedian ? [...isoList, "__MEDIAN"] : isoList;
  const labels = paramSlugs.map((p) => paramAbbrev(p, lang));
  return (
    <div className="space-y-2">
      <div className="grid gap-4" style={{ gridTemplateColumns: `repeat(auto-fit, minmax(260px, 1fr))` }}>
        {ids.map((id) => {
          const isMedian = id === "__MEDIAN";
          const name = isMedian
            ? t("components-compare-CompareRadar.latam_median")
            : countryName(id, lang) || id;
          const values = paramSlugs.map((p) => (isMedian ? latamMedianNormalized[p] : normalized[p]?.[id]) ?? null);
          return (
            <article key={id} className="border-2 border-[var(--hairline)] bg-[var(--paper)] p-3">
              <header className="flex items-baseline justify-between mb-2">
                <h3 className={`text-xs font-mono uppercase tracking-wider ${isMedian ? "text-[var(--ink-3)]" : "text-[var(--accent)]"}`}>
                  {isMedian ? t("components-compare-CompareRadar.median") : id}
                </h3>
                <span className="text-[10px] text-[var(--ink-3)]">{name}</span>
              </header>
              <Radar values={values} labels={labels} accent={isMedian ? "var(--ink-3)" : "var(--accent)"} />
            </article>
          );
        })}
      </div>
      <p className="text-[10px] leading-relaxed text-[var(--ink-4)] max-w-[820px]">
        {scale === "index"
          ? t("components-compare-CompareRadar.method_index")
          : t("components-compare-CompareRadar.method_value")}
      </p>
    </div>
  );
}

function Radar({
  values,
  labels,
  accent,
}: {
  values: (number | null)[];
  labels: string[];
  accent: string;
}) {
  const ref = useRef<SVGSVGElement>(null);
  useEffect(() => {
    const svg = ref.current;
    if (!svg) return;
    while (svg.firstChild) svg.removeChild(svg.firstChild);

    const W = svg.clientWidth || 240;
    const H = 220;
    const cx = W / 2;
    const cy = H / 2 + 4;
    const radius = Math.min(W, H) / 2 - 30;

    const root = d3.select(svg).attr("viewBox", `0 0 ${W} ${H}`);
    const g = root.append("g").attr("transform", `translate(${cx},${cy})`);
    const k = labels.length;
    const angle = d3.scaleLinear().domain([0, k]).range([0, 2 * Math.PI]);

    // grid rings + numeric scale labels (0–100, normalized)
    [0.25, 0.5, 0.75, 1].forEach((v) => {
      g.append("circle")
        .attr("r", radius * v)
        .attr("fill", "none")
        .attr("stroke", "var(--color-line-soft, #e3e6ea)")
        .attr("stroke-dasharray", v === 1 ? "" : "2 3");
      // Ring value, just right of the vertical (12 o'clock) so it dodges the top axis label.
      g.append("text")
        .attr("x", 4)
        .attr("y", -radius * v + 2)
        .attr("font-size", 7)
        .attr("font-family", "var(--font-mono)")
        .attr("fill", "var(--color-ink-mute, #6d7380)")
        .attr("opacity", 0.7)
        .text(`${v * 100}`);
    });

    // axes
    labels.forEach((lbl, i) => {
      const a = angle(i) - Math.PI / 2;
      g.append("line")
        .attr("x1", 0).attr("y1", 0)
        .attr("x2", radius * Math.cos(a))
        .attr("y2", radius * Math.sin(a))
        .attr("stroke", "var(--color-line-soft, #e3e6ea)");
      g.append("text")
        .attr("x", (radius + 12) * Math.cos(a))
        .attr("y", (radius + 12) * Math.sin(a))
        .attr("font-size", 9)
        .attr("font-family", "var(--font-sans)")
        .attr("fill", "var(--color-ink-mute, #6d7380)")
        .attr("text-anchor", Math.cos(a) > 0.1 ? "start" : Math.cos(a) < -0.1 ? "end" : "middle")
        .attr("alignment-baseline", "middle")
        .text(lbl);
    });

    // polygon (skip missing)
    const points = values.map((v, i) => {
      if (v == null || !Number.isFinite(v)) return null;
      const a = angle(i) - Math.PI / 2;
      const r = radius * Math.max(0, Math.min(1, v));
      return [r * Math.cos(a), r * Math.sin(a)] as [number, number];
    });
    const valid = points.filter((p): p is [number, number] => !!p);
    if (valid.length >= 3) {
      g.append("polygon")
        .attr("points", valid.map((p) => p.join(",")).join(" "))
        .attr("fill", accent)
        .attr("fill-opacity", 0.18)
        .attr("stroke", accent)
        .attr("stroke-width", 1.5);
    }
    points.forEach((p) => {
      if (!p) return;
      g.append("circle")
        .attr("cx", p[0]).attr("cy", p[1]).attr("r", 3)
        .attr("fill", accent);
    });
  }, [values, labels, accent]);

  return <svg ref={ref} className="w-full h-[220px]" />;
}
