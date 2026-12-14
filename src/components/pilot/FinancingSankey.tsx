import { useEffect, useRef } from "react";
import * as d3 from "d3";
import type { FinancingEdge } from "@/types/pilot";
import { useT } from "@/i18n/I18nProvider";

interface SankeyNode {
  name: string;
  col: number;
}

/**
 * Minimal hand-rolled sankey: 3 columns (source → vehicle → use).
 * No external dep; uses d3 for layout but no d3-sankey.
 * Width × height fixed; flows weighted by `value` (relative shares).
 */
export function FinancingSankey({ edges, dfiShare, privShare, pubShare }: {
  edges: FinancingEdge[];
  dfiShare: number;
  privShare: number;
  pubShare: number;
}) {
  const ref = useRef<SVGSVGElement>(null);
  const t = useT();
  const L = {
    multilateral: t("pilots.financing.multilateral"),
    private: t("pilots.financing.private"),
    public: t("pilots.financing.public"),
    vehicle: t("pilots.financing.vehicle"),
  };

  useEffect(() => {
    const svg = ref.current;
    if (!svg) return;
    while (svg.firstChild) svg.removeChild(svg.firstChild);

    const W = 520, H = 240;
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    const g = d3.select(svg);

    // Sources column — driven by live slider state. We collapse template's 4
    // template sources into the 3 user-controlled buckets.
    const sources = [
      { name: L.multilateral, value: dfiShare },
      { name: L.private, value: privShare },
      { name: L.public, value: pubShare },
    ].filter((s) => s.value > 0);

    const vehicleNode = { name: L.vehicle };

    const usesFromTemplate = edges.filter((e) => e.kind === "vehicle");
    // sum to 100 for visual purposes
    const usesTotal = usesFromTemplate.reduce((a, e) => a + e.value, 0) || 100;
    const uses = usesFromTemplate.map((e) => ({ name: e.to, value: (e.value / usesTotal) * 100 }));

    // Layout columns. Left margin must fit the end-anchored source labels
    // (~28 mono chars at 9px ≈ 150px) or they clip off the canvas.
    const cols = [160, 265, W - 40 - 140];
    const colWidth = 14;
    const padTop = 20, padBot = 20;
    const innerH = H - padTop - padBot;

    const ySource = layoutColumn(sources.map((s) => s.value), padTop, innerH, 6);
    const yVehicle = [{ y: padTop + 4, h: innerH - 8 }];
    const yUses = layoutColumn(uses.map((u) => u.value), padTop, innerH, 6);

    // Source rects + flows to vehicle
    sources.forEach((s, i) => {
      g.append("rect")
        .attr("x", cols[0]).attr("y", ySource[i].y)
        .attr("width", colWidth).attr("height", ySource[i].h)
        .attr("fill", "var(--accent)").attr("fill-opacity", 0.8);
      // Skip text label when band is too thin to read.
      if (ySource[i].h >= 10) {
        g.append("text")
          .attr("x", cols[0] - 6).attr("y", ySource[i].y + ySource[i].h / 2 + 3)
          .attr("text-anchor", "end").attr("fill", "var(--ink-2)")
          .attr("font-size", 9).attr("font-family", "var(--font-mono, ui-monospace)")
          .text(truncate(`${s.name} · ${s.value.toFixed(0)}%`, 28));
      }
      // Flow path source → vehicle (proportional band)
      const x0 = cols[0] + colWidth;
      const x1 = cols[1];
      const sourceCenter = ySource[i].y + ySource[i].h / 2;
      const vehicleStart = yVehicle[0].y + (yVehicle[0].h * cumulativeRatio(sources, i));
      const vehicleEnd = yVehicle[0].y + (yVehicle[0].h * cumulativeRatio(sources, i + 1));
      const path = bandPath(x0, sourceCenter - ySource[i].h / 2, sourceCenter + ySource[i].h / 2, x1, vehicleStart, vehicleEnd);
      g.append("path").attr("d", path)
        .attr("fill", "var(--accent)").attr("fill-opacity", 0.18)
        .attr("stroke", "var(--accent)").attr("stroke-opacity", 0.25);
    });

    // Vehicle rect
    g.append("rect")
      .attr("x", cols[1]).attr("y", yVehicle[0].y)
      .attr("width", colWidth).attr("height", yVehicle[0].h)
      .attr("fill", "var(--accent-2)").attr("fill-opacity", 0.85);
    g.append("text")
      .attr("x", cols[1] + colWidth / 2).attr("y", yVehicle[0].y - 8)
      .attr("text-anchor", "middle")
      .attr("fill", "var(--ink)").attr("font-size", 9)
      .attr("font-family", "var(--font-mono, ui-monospace)").text(vehicleNode.name);

    // Vehicle → uses
    uses.forEach((u, i) => {
      g.append("rect")
        .attr("x", cols[2]).attr("y", yUses[i].y)
        .attr("width", colWidth).attr("height", yUses[i].h)
        .attr("fill", "var(--accent-2)").attr("fill-opacity", 0.6);
      if (yUses[i].h >= 10) {
        g.append("text")
          .attr("x", cols[2] + colWidth + 6).attr("y", yUses[i].y + yUses[i].h / 2 + 3)
          .attr("fill", "var(--ink-2)").attr("font-size", 9)
          .attr("font-family", "var(--font-mono, ui-monospace)").text(truncate(`${u.name} · ${u.value.toFixed(0)}%`, 28));
      }

      const x0 = cols[1] + colWidth;
      const x1 = cols[2];
      const vStart = yVehicle[0].y + (yVehicle[0].h * cumulativeRatio(uses, i));
      const vEnd = yVehicle[0].y + (yVehicle[0].h * cumulativeRatio(uses, i + 1));
      const path = bandPath(x0, vStart, vEnd, x1, yUses[i].y, yUses[i].y + yUses[i].h);
      g.append("path").attr("d", path)
        .attr("fill", "var(--accent-2)").attr("fill-opacity", 0.16)
        .attr("stroke", "var(--accent-2)").attr("stroke-opacity", 0.22);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [edges, dfiShare, privShare, pubShare, L.multilateral, L.private, L.public, L.vehicle]);

  return (
    <section className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-4">
      <h3 className="font-mono uppercase tracking-wider text-[11px] text-[var(--ink-3)] mb-2">
        {t("pilots.section.financing")}
      </h3>
      <div className="overflow-x-auto" style={{ WebkitOverflowScrolling: "touch" }}>
        <svg
          ref={ref}
          className="w-full h-auto"
          style={{ minWidth: 480 }}
          role="img"
          aria-label={t("pilots.financing.aria")}
        />
      </div>
    </section>
  );
}

function layoutColumn(values: number[], yStart: number, totalH: number, gap: number): { y: number; h: number }[] {
  const sum = values.reduce((a, b) => a + b, 0) || 1;
  const usable = totalH - gap * (values.length - 1);
  let y = yStart;
  return values.map((v) => {
    const h = (v / sum) * usable;
    const seg = { y, h };
    y += h + gap;
    return seg;
  });
}

function cumulativeRatio(arr: { value: number }[], upTo: number): number {
  const total = arr.reduce((a, b) => a + b.value, 0) || 1;
  let acc = 0;
  for (let i = 0; i < upTo && i < arr.length; i++) acc += arr[i].value;
  return acc / total;
}

function truncate(s: string, max: number): string {
  return s.length <= max ? s : s.slice(0, max - 1) + "…";
}

function bandPath(x0: number, y0a: number, y0b: number, x1: number, y1a: number, y1b: number): string {
  const cx = (x0 + x1) / 2;
  return [
    `M ${x0} ${y0a}`,
    `C ${cx} ${y0a}, ${cx} ${y1a}, ${x1} ${y1a}`,
    `L ${x1} ${y1b}`,
    `C ${cx} ${y1b}, ${cx} ${y0b}, ${x0} ${y0b}`,
    "Z",
  ].join(" ");
}
