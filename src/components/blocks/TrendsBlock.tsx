import { useEffect, useMemo, useRef, useState } from "react";
import * as d3 from "d3";
import { Block } from "./Block";
import type { ParameterPayload, TrendEvent } from "../../types/parameter";
import { useT, useLang } from "../../i18n/I18nProvider";
import { CiteRef } from "../citations/CiteRef";
import { ChartRange } from "../charts/ChartRange";
import { fmtDateShort } from "../../lib/format";
import { pickSuffixed } from "../../lib/localize-geo";

type RangeWindow = "5y" | "10y" | "25y" | "all";

interface ProjPoint { year: number; value: number; lo: number; hi: number }

interface PeersField {
  years: number[];
  lac_median: (number | null)[];
  lac_p25: (number | null)[];
  lac_p75: (number | null)[];
  lac_best: (number | null)[];
  n: number[];
  rank_latest: number;
  of_latest: number;
  gap_to_median_pct: number | null;
  vs_median_qualifier: "better" | "worse" | "near";
}
interface ProjectionField {
  to_year: number;
  points: ProjPoint[];
  slope_pct_per_year: number;
  reaches_target_year: number | null;
}
interface StatsField {
  latest_year: number;
  latest_value: number;
  latest_vs_median_pct: number | null;
  cagr_5y_pct: number | null;
  delta_10y_pct: number | null;
  peak: { year: number; value: number };
  trough: { year: number; value: number };
  event_deltas: { event_index: number; pre_year: number; post_year: number; delta_pct: number }[];
}

interface TrendFile {
  parameter: string;
  iso3: string;
  primary_indicator: string;
  unit: string;
  good_direction: "up" | "down" | "neutral";
  source: "world-bank" | "oecd" | "v-dem" | "national" | "synthesised";
  citation_id: string;
  generated_at: string;
  series: { year: number; value: number }[];
  events: TrendEvent[];
  peers?: PeersField;
  projection?: ProjectionField;
  stats?: StatsField;
  story_es?: string;
  story_en?: string;
  /** Not baked yet (0/189 trend files as of this writing) — declared so PT
   *  lights up automatically the moment the ingest starts emitting it. */
  story_pt?: string;
}

const FILE_CACHE = new Map<string, Promise<TrendFile | null>>();
function loadTrendFile(parameter: string, iso3: string): Promise<TrendFile | null> {
  const key = `${parameter}__${iso3}`;
  let cached = FILE_CACHE.get(key);
  if (!cached) {
    cached = fetch(`/data/trends/${key}.json`)
      .then((r) => (r.ok ? (r.json() as Promise<TrendFile>) : null))
      .catch(() => null);
    FILE_CACHE.set(key, cached);
  }
  return cached;
}

export function TrendsBlock({
  payload,
  onWindowChange,
}: {
  payload: ParameterPayload;
  onWindowChange?: (window: { start: number; end: number }) => void;
}) {
  const t = useT();
  const { lang: locale } = useLang();
  const [range, setRange] = useState<RangeWindow>("10y");
  const [hover, setHover] = useState<{ event: TrendEvent; x: number; y: number } | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [file, setFile] = useState<TrendFile | null>(null);
  const [showProjection, setShowProjection] = useState(true);
  const [showPeers, setShowPeers] = useState(true);
  const ref = useRef<SVGSVGElement>(null);

  useEffect(() => {
    let cancelled = false;
    loadTrendFile(payload.parameter, payload.geography_id).then((f) => {
      if (!cancelled) setFile(f);
    });
    return () => { cancelled = true; };
  }, [payload.parameter, payload.geography_id]);

  const fullSeries = file?.series ?? payload.trends.primary;
  const events = file?.events ?? payload.trends.events;
  const citationId = file?.citation_id ?? payload.trends.primary_citation_id;
  const source = file?.source ?? "synthesised";
  const unit = file?.unit ?? "";
  const goodDirection = file?.good_direction ?? "up";
  const peers = file?.peers;
  const projection = file?.projection;
  const stats = file?.stats;
  // Three-way, ES-fallback: a `locale === "en" ? _en : _es` ternary left PT
  // structurally unreachable. pickSuffixed resolves _en/_pt and falls back to
  // story_es, so ES output is unchanged and PT upgrades itself when story_pt lands.
  const story = pickSuffixed(file ?? undefined, "story", locale) || undefined;

  const filtered = useMemo(() => {
    const sorted = [...fullSeries].sort((a, b) => a.year - b.year);
    const last = sorted[sorted.length - 1]?.year ?? new Date().getFullYear();
    if (range === "all") return sorted;
    const cut = range === "5y" ? last - 5 : range === "10y" ? last - 10 : last - 25;
    return sorted.filter((p) => p.year >= cut);
  }, [fullSeries, range]);

  // The window actually on screen — observed span, extended to the projection
  // horizon when the projection overlay is shown. Surfaced as a chart caption.
  const visibleRange = useMemo(() => {
    if (!filtered.length) return "";
    const from = filtered[0].year;
    const to = showProjection && projection ? projection.to_year : filtered[filtered.length - 1].year;
    return from === to ? `${from}` : `${from}–${to}`;
  }, [filtered, showProjection, projection]);

  // Render the chart
  useEffect(() => {
    const svg = ref.current;
    if (!svg) return;
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    if (!filtered.length) return;

    const W = svg.clientWidth || 640;
    const H = 260;
    const M = { top: 28, right: 64, bottom: 32, left: 44 };

    const root = d3.select(svg).attr("viewBox", `0 0 ${W} ${H}`);

    const firstYear = filtered[0].year;
    const lastYear = filtered[filtered.length - 1].year;
    const xMaxYear = showProjection && projection ? projection.to_year : lastYear;

    // Build aligned peer series for the visible window
    const peerLinesYears = peers ? peers.years : [];
    const peerInWindow = peerLinesYears
      .map((y, i) => ({
        year: y,
        median: peers!.lac_median[i],
        p25: peers!.lac_p25[i],
        p75: peers!.lac_p75[i],
        best: peers!.lac_best[i],
      }))
      .filter((p) => p.year >= firstYear && p.year <= xMaxYear);
    const peerMedianPts = peerInWindow.filter((p) => p.median != null) as { year: number; median: number }[];
    const peerIqrPts = peerInWindow.filter((p) => p.p25 != null && p.p75 != null) as { year: number; p25: number; p75: number }[];

    // Projection points within window
    const projPts = showProjection && projection ? projection.points.filter((p) => p.year <= xMaxYear) : [];

    // X scale extends to xMaxYear (so projection is visible)
    const x = d3.scaleLinear()
      .domain([firstYear, xMaxYear])
      .range([M.left, W - M.right]);

    // Y scale considers country values + peer band + projection band
    const yCandidates: number[] = [];
    for (const p of filtered) yCandidates.push(p.value);
    if (showPeers) {
      for (const p of peerMedianPts) yCandidates.push(p.median);
      for (const p of peerIqrPts) { yCandidates.push(p.p25); yCandidates.push(p.p75); }
    }
    if (showProjection) {
      for (const p of projPts) { yCandidates.push(p.value); yCandidates.push(p.lo); yCandidates.push(p.hi); }
    }
    const yExt = d3.extent(yCandidates) as [number, number];
    const pad = (yExt[1] - yExt[0]) * 0.15 || 1;
    const y = d3.scaleLinear().domain([yExt[0] - pad, yExt[1] + pad]).range([H - M.bottom, M.top]);

    // X axis
    root.append("g")
      .attr("transform", `translate(0,${H - M.bottom})`)
      .call(d3.axisBottom(x).tickFormat((v) => `${v}`).ticks(Math.min(xMaxYear - firstYear, 9)).tickSize(0))
      .call((g) => g.select(".domain").attr("stroke", "var(--color-line)"))
      .call((g) => g.selectAll("text").attr("fill", "var(--color-ink-mute)").attr("font-family", "var(--font-mono)").attr("font-size", 10));

    // Y axis with unit label
    root.append("g")
      .attr("transform", `translate(${M.left},0)`)
      .call(d3.axisLeft(y).ticks(4).tickSize(-(W - M.left - M.right)))
      .call((g) => g.select(".domain").remove())
      .call((g) => g.selectAll("line").attr("stroke", "var(--color-line-soft)"))
      .call((g) => g.selectAll("text").attr("fill", "var(--color-ink-mute)").attr("font-family", "var(--font-mono)").attr("font-size", 10));
    if (unit) {
      root.append("text")
        .attr("x", M.left)
        .attr("y", M.top - 12)
        .attr("fill", "var(--color-ink-dim)")
        .attr("font-family", "var(--font-mono)")
        .attr("font-size", 10)
        .text(unit);
    }

    // Direction arrow at top-left ("↑ es mejor" / "↓ es mejor")
    if (goodDirection !== "neutral") {
      const labelTxt = goodDirection === "up"
        ? t("components-blocks-TrendsBlock.dir_up_better")
        : t("components-blocks-TrendsBlock.dir_down_better");
      root.append("text")
        .attr("x", W - M.right)
        .attr("y", M.top - 12)
        .attr("text-anchor", "end")
        .attr("fill", "var(--color-ink-dim)")
        .attr("font-family", "var(--font-mono)")
        .attr("font-size", 10)
        .text(labelTxt);
    }

    // Vertical divider between observed and projected
    if (showProjection && projPts.length) {
      root.append("line")
        .attr("x1", x(lastYear))
        .attr("x2", x(lastYear))
        .attr("y1", M.top)
        .attr("y2", H - M.bottom)
        .attr("stroke", "var(--color-line)")
        .attr("stroke-dasharray", "1 2");
    }

    // IQR band (very faint)
    if (showPeers && peerIqrPts.length > 1) {
      const iqr = d3.area<{ year: number; p25: number; p75: number }>()
        .x((p) => x(p.year))
        .y0((p) => y(p.p25))
        .y1((p) => y(p.p75))
        .curve(d3.curveMonotoneX);
      root.append("path")
        .datum(peerIqrPts)
        .attr("fill", "var(--color-ink-mute)")
        .attr("fill-opacity", 0.06)
        .attr("d", iqr);
    }

    // LAC median ghost line (dashed)
    if (showPeers && peerMedianPts.length > 1) {
      const medLine = d3.line<{ year: number; median: number }>()
        .x((p) => x(p.year))
        .y((p) => y(p.median))
        .curve(d3.curveMonotoneX);
      root.append("path")
        .datum(peerMedianPts)
        .attr("fill", "none")
        .attr("stroke", "var(--color-ink-mute)")
        .attr("stroke-width", 1)
        .attr("stroke-dasharray", "3 3")
        .attr("d", medLine);
      // Label at far-right end
      const last = peerMedianPts[peerMedianPts.length - 1];
      root.append("text")
        .attr("x", x(last.year) + 4)
        .attr("y", y(last.median))
        .attr("dy", 3)
        .attr("fill", "var(--color-ink-mute)")
        .attr("font-family", "var(--font-mono)")
        .attr("font-size", 9)
        .attr("paint-order", "stroke")
        .attr("stroke", "var(--color-paper)")
        .attr("stroke-width", 3)
        .attr("stroke-linejoin", "round")
        .text(t("components-blocks-TrendsBlock.lac_median_label"));
    }

    // Direction-aware fill color for the country line
    const performingWell = stats?.latest_vs_median_pct != null && stats.latest_vs_median_pct > 0;
    const accentColor = performingWell ? "var(--color-good)" : "var(--color-warn)";

    // Country area + line
    const area = d3.area<{ year: number; value: number }>()
      .x((p) => x(p.year))
      .y0(H - M.bottom)
      .y1((p) => y(p.value))
      .curve(d3.curveMonotoneX);
    const line = d3.line<{ year: number; value: number }>()
      .x((p) => x(p.year))
      .y((p) => y(p.value))
      .curve(d3.curveMonotoneX);
    root.append("path")
      .datum(filtered)
      .attr("fill", accentColor)
      .attr("fill-opacity", 0.08)
      .attr("d", area);
    root.append("path")
      .datum(filtered)
      .attr("fill", "none")
      .attr("stroke", accentColor)
      .attr("stroke-width", 2)
      .attr("d", line);

    // Projection (dashed extension)
    if (showProjection && projPts.length) {
      const projLine = d3.line<ProjPoint>().x((p) => x(p.year)).y((p) => y(p.value)).curve(d3.curveMonotoneX);
      // Confidence band
      const projBand = d3.area<ProjPoint>().x((p) => x(p.year)).y0((p) => y(p.lo)).y1((p) => y(p.hi)).curve(d3.curveMonotoneX);
      // Anchor the projection to the last observed point so the dashed line
      // continues from where the solid line ends rather than jumping.
      const anchored: ProjPoint[] = [
        { year: filtered[filtered.length - 1].year, value: filtered[filtered.length - 1].value, lo: filtered[filtered.length - 1].value, hi: filtered[filtered.length - 1].value },
        ...projPts,
      ];
      root.append("path")
        .datum(anchored)
        .attr("fill", accentColor)
        .attr("fill-opacity", 0.05)
        .attr("d", projBand);
      root.append("path")
        .datum(anchored)
        .attr("fill", "none")
        .attr("stroke", accentColor)
        .attr("stroke-width", 1.5)
        .attr("stroke-dasharray", "4 4")
        .attr("d", projLine);
      // Project terminal label
      const term = projPts[projPts.length - 1];
      if (term) {
        root.append("text")
          .attr("x", x(term.year) - 4)
          .attr("y", y(term.value) - 6)
          .attr("text-anchor", "end")
          .attr("fill", accentColor)
          .attr("font-family", "var(--font-mono)")
          .attr("font-size", 10)
          .attr("paint-order", "stroke")
          .attr("stroke", "var(--color-paper)")
          .attr("stroke-width", 3)
          .attr("stroke-linejoin", "round")
          .text(`${fmtNum(term.value)} · ${term.year}`);
      }
    }

    // Peak / trough / current annotations on the country line
    if (stats) {
      const annotateDot = (
        cx: number,
        cy: number,
        label: string,
        color: string,
        anchor: "start" | "end" = "start",
        dy = -6,
        textColor = "var(--color-ink-mute)",
      ) => {
        const g = root.append("g");
        g.append("circle").attr("cx", cx).attr("cy", cy).attr("r", 3).attr("fill", color);
        g.append("text")
          .attr("x", anchor === "start" ? cx + 6 : cx - 6)
          .attr("y", cy + dy)
          .attr("text-anchor", anchor)
          .attr("fill", textColor)
          .attr("font-family", "var(--font-mono)")
          .attr("font-size", 9)
          // Halo so the digits stay legible over lines/bands behind them
          .attr("paint-order", "stroke")
          .attr("stroke", "var(--color-paper)")
          .attr("stroke-width", 3)
          .attr("stroke-linejoin", "round")
          .text(label);
      };
      const cur = filtered[filtered.length - 1];
      // Only show peak/trough if they're meaningfully different from each other,
      // inside the window, AND not on the same year as the current dot — otherwise
      // their labels stack on top of the current-value label and turn to mush.
      const peakInWin = stats.peak.year >= firstYear && stats.peak.year <= lastYear;
      const troughInWin = stats.trough.year >= firstYear && stats.trough.year <= lastYear;
      const distinct = stats.peak.year !== stats.trough.year;
      if (peakInWin && distinct && stats.peak.year !== cur.year) {
        annotateDot(x(stats.peak.year), y(stats.peak.value), `${t("components-blocks-TrendsBlock.peak")} ${fmtNum(stats.peak.value)}`, "var(--color-ink-mute)");
      }
      if (troughInWin && distinct && stats.trough.year !== cur.year) {
        // Trough sits at a low point — drop its label below the dot so it clears the line.
        annotateDot(x(stats.trough.year), y(stats.trough.value), `${t("components-blocks-TrendsBlock.trough")} ${fmtNum(stats.trough.value)}`, "var(--color-ink-mute)", "start", 14);
      }
      // Current value, pinned to the latest point (accent-colored to match the line)
      annotateDot(x(cur.year), y(cur.value), `${fmtNum(cur.value)}`, accentColor, "start", -8, accentColor);
    }

    // Event markers + delta callouts
    const eventsInWindow = events.filter((e) => {
      const y0 = new Date(e.date).getFullYear();
      return y0 >= firstYear && y0 <= lastYear;
    });
    const ev = root.append("g").selectAll("g.ev").data(eventsInWindow).enter().append("g")
      .attr("transform", (e) => `translate(${x(new Date(e.date).getFullYear())},0)`)
      .style("cursor", "pointer")
      .on("mouseenter", (_, e) => {
        const px = x(new Date(e.date).getFullYear());
        const svgEl = ref.current;
        const containerEl = containerRef.current;
        if (!svgEl || !containerEl) { setHover({ event: e, x: px, y: M.top }); return; }
        const svgRect = svgEl.getBoundingClientRect();
        const contRect = containerEl.getBoundingClientRect();
        // Convert viewBox coords to container-relative pixels
        const scaleX = svgRect.width / W;
        const scaleY = svgRect.height / H;
        const localX = (svgRect.left - contRect.left) + px * scaleX;
        const localY = (svgRect.top - contRect.top) + M.top * scaleY;
        setHover({ event: e, x: localX, y: localY });
      })
      .on("mouseleave", () => setHover(null));
    // Wider invisible hit area for easier hovering
    ev.append("rect")
      .attr("x", -10)
      .attr("y", M.top - 6)
      .attr("width", 20)
      .attr("height", H - M.bottom - M.top + 6)
      .attr("fill", "transparent");
    ev.append("line")
      .attr("y1", M.top)
      .attr("y2", H - M.bottom)
      .attr("stroke", "var(--color-warn)")
      .attr("stroke-dasharray", "2 3")
      .attr("stroke-opacity", 0.45);
    ev.append("circle").attr("cy", M.top).attr("r", 4).attr("fill", "var(--color-warn)");
    // Delta callouts for events that have computed pre/post deltas
    if (stats?.event_deltas?.length) {
      stats.event_deltas.forEach((d) => {
        const evt = events[d.event_index];
        if (!evt) return;
        const evYear = new Date(evt.date).getFullYear();
        if (evYear < firstYear || evYear > lastYear) return;
        // Direction-aware coloring: a "+" delta on a good=down indicator means worsening.
        const adjusted = goodDirection === "down" ? -d.delta_pct : d.delta_pct;
        const color = adjusted > 0 ? "var(--color-good)" : "var(--color-bad)";
        const sign = d.delta_pct >= 0 ? "+" : "";
        root.append("text")
          .attr("x", x(evYear) + 4)
          .attr("y", M.top + 12)
          .attr("fill", color)
          .attr("font-family", "var(--font-mono)")
          .attr("font-size", 10)
          .attr("paint-order", "stroke")
          .attr("stroke", "var(--color-paper)")
          .attr("stroke-width", 3)
          .attr("stroke-linejoin", "round")
          .text(`${sign}${d.delta_pct.toFixed(0)}%`);
      });
    }

    // Brush (preserve simulator re-anchor behaviour)
    const brush = d3.brushX()
      .extent([[M.left, M.top], [W - M.right, H - M.bottom]])
      .on("end", (e) => {
        if (!e.selection) return;
        const [x0, x1] = e.selection as [number, number];
        const start = Math.round(x.invert(x0));
        const end = Math.round(x.invert(x1));
        onWindowChange?.({ start, end });
      });
    const brushG = root.append("g").attr("class", "brush").call(brush);
    brushG.selectAll(".selection").attr("fill", accentColor).attr("fill-opacity", 0.06).attr("stroke", accentColor).attr("stroke-opacity", 0.25);
  }, [filtered, events, peers, projection, stats, showProjection, showPeers, goodDirection, unit, locale, onWindowChange]);

  // Header chip + right-side controls
  const qualifierChip = peers ? (
    <span
      className={`text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 ${
        peers.vs_median_qualifier === "better"
          ? "text-good border border-good"
          : peers.vs_median_qualifier === "worse"
            ? "text-bad border border-bad"
            : "text-ink-mute border border-[var(--color-line)]"
      }`}
      title={peers.gap_to_median_pct != null ? t("components-blocks-TrendsBlock.gap_vs_lac_title", { pct: peers.gap_to_median_pct.toFixed(0) }) : undefined}
    >
      {peers.vs_median_qualifier === "better"
        ? t("components-blocks-TrendsBlock.qualifier_ahead")
        : peers.vs_median_qualifier === "worse"
          ? t("components-blocks-TrendsBlock.qualifier_behind")
          : t("components-blocks-TrendsBlock.qualifier_near")}
    </span>
  ) : null;

  const proj2035 = projection?.points[projection.points.length - 1]?.value;

  return (
    <Block
      title={t("block.trends.title")}
      subtitle={story}
      right={
        <div className="flex items-center gap-2 text-xs font-mono">
          <ChartRange range={visibleRange} />
          {qualifierChip}
          <div className="flex gap-1">
            {(["5y", "10y", "25y", "all"] as RangeWindow[]).map((w) => (
              <button
                key={w}
                onClick={() => setRange(w)}
                className={`px-2 py-1 rounded ${range === w ? "bg-accent-soft text-good" : "text-ink-mute hover:text-ink"}`}
              >
                {w === "all" ? t("components-blocks-TrendsBlock.range_all") : w}
              </button>
            ))}
          </div>
        </div>
      }
    >
      {/* Stat strip — 3 cells of pre-computed context */}
      {stats && peers && (
        <div className="grid grid-cols-3 gap-px bg-[var(--color-line)] border border-[var(--color-line)] mb-3 text-xs">
          <StatCell
            label={t("components-blocks-TrendsBlock.stat_cagr_5y")}
            value={stats.cagr_5y_pct != null ? `${stats.cagr_5y_pct >= 0 ? "+" : ""}${stats.cagr_5y_pct.toFixed(1)}%` : "—"}
            tone={stats.cagr_5y_pct == null ? "neutral" : (goodDirection === "down" ? -stats.cagr_5y_pct : stats.cagr_5y_pct) > 0 ? "good" : "bad"}
          />
          <StatCell
            label={t("components-blocks-TrendsBlock.stat_vs_lac_median")}
            value={peers.gap_to_median_pct != null
              ? `${peers.gap_to_median_pct >= 0 ? "+" : ""}${peers.gap_to_median_pct.toFixed(0)}%`
              : "—"}
            tone={peers.vs_median_qualifier === "better" ? "good" : peers.vs_median_qualifier === "worse" ? "bad" : "neutral"}
            hint={t("components-blocks-TrendsBlock.rank_hint", { rank: peers.rank_latest, of: peers.of_latest })}
          />
          <StatCell
            label={t("components-blocks-TrendsBlock.stat_proj_2035")}
            value={proj2035 != null ? `${fmtNum(proj2035)} ${unit}` : "—"}
            tone="neutral"
            hint={projection ? `${projection.slope_pct_per_year >= 0 ? "+" : ""}${projection.slope_pct_per_year.toFixed(1)}%/a` : undefined}
          />
        </div>
      )}
      {projection && showProjection && (
        <p className="text-[10px] text-ink-dim leading-snug mb-3">{t("components-blocks-TrendsBlock.projection_note")}</p>
      )}

      <div ref={containerRef} className="relative">
        <svg ref={ref} className="w-full h-[260px]" />
        {hover && (
          <div
            className="pointer-events-none absolute z-10 panel-soft border border-[var(--color-line)] px-2 py-1.5 max-w-[220px]"
            style={{
              // Clamp inside the container so the tooltip never leaves the
              // viewport on narrow screens (flipping alone overflows < 480px).
              left: `${Math.max(4, Math.min(hover.x + 8, (containerRef.current?.clientWidth ?? 320) - 224))}px`,
              top: `${hover.y}px`,
            }}
          >
            <div className="text-[10px] font-mono uppercase tracking-wider text-warn">
              {fmtDateShort(hover.event.date, locale)}
            </div>
            <div className="text-xs text-ink mt-0.5 leading-snug">{hover.event.label}</div>
            <div className="text-[10px] font-mono text-ink-dim mt-1 uppercase tracking-wider">
              {hover.event.kind}
            </div>
          </div>
        )}
      </div>

      <div className="mt-2 flex items-center justify-between flex-wrap gap-2">
        <div className="text-[10px] text-ink-dim font-mono uppercase tracking-wider">
          <CiteRef id={citationId}>
            {t("components-blocks-TrendsBlock.source_line", { source, count: filtered.length, from: filtered[0]?.year ?? "—", to: filtered[filtered.length - 1]?.year ?? "—" })}
          </CiteRef>
        </div>
        <div className="flex items-center gap-3 text-[10px] font-mono">
          {peers && (
            <button
              type="button"
              onClick={() => setShowPeers((v) => !v)}
              className={`uppercase tracking-wider transition-colors ${showPeers ? "text-ink-mute hover:text-ink" : "text-ink-dim hover:text-ink-mute"}`}
            >
              {showPeers ? "✓" : "○"} {t("components-blocks-TrendsBlock.lac_peers")}
            </button>
          )}
          {projection && (
            <button
              type="button"
              onClick={() => setShowProjection((v) => !v)}
              className={`uppercase tracking-wider transition-colors ${showProjection ? "text-ink-mute hover:text-ink" : "text-ink-dim hover:text-ink-mute"}`}
            >
              {showProjection ? "✓" : "○"} {t("components-blocks-TrendsBlock.projection_toggle")}
            </button>
          )}
        </div>
      </div>

      {events.length > 0 && (
        <div className="mt-3">
          <div className="text-xs text-ink-mute uppercase tracking-wide mb-2">{t("block.trends.events")}</div>
          <div className="flex flex-wrap gap-2">
            {events.map((e, i) => {
              const delta = stats?.event_deltas?.find((d) => d.event_index === i);
              const adjusted = delta ? (goodDirection === "down" ? -delta.delta_pct : delta.delta_pct) : 0;
              const deltaTone = !delta ? "" : adjusted > 0 ? "text-good" : "text-bad";
              return (
                <span
                  key={i}
                  className={`text-xs panel-soft px-2 py-1 inline-flex items-baseline gap-2 ${hover?.event === e ? "border-accent" : ""}`}
                >
                  <span className="text-warn font-mono">{fmtDateShort(e.date, locale)}</span>
                  <CiteRef id={e.citation_id}>
                    <span className="text-ink-mute">{e.label}</span>
                  </CiteRef>
                  {delta && (
                    <span className={`font-mono ${deltaTone}`}>
                      {delta.delta_pct >= 0 ? "+" : ""}{delta.delta_pct.toFixed(0)}% / {delta.post_year - delta.pre_year}a
                    </span>
                  )}
                </span>
              );
            })}
          </div>
        </div>
      )}
    </Block>
  );
}

function StatCell({ label, value, tone, hint }: { label: string; value: string; tone: "good" | "bad" | "neutral"; hint?: string }) {
  const color = tone === "good" ? "text-good" : tone === "bad" ? "text-bad" : "text-ink";
  return (
    <div className="bg-[var(--color-paper)] px-3 py-2">
      <div className="text-[10px] uppercase tracking-wider text-ink-dim font-mono">{label}</div>
      <div className={`text-sm font-mono tabular-nums ${color} mt-0.5`}>{value}</div>
      {hint && <div className="text-[10px] text-ink-dim font-mono mt-0.5">{hint}</div>}
    </div>
  );
}

function fmtNum(n: number): string {
  if (!Number.isFinite(n)) return "—";
  const abs = Math.abs(n);
  if (abs >= 1000) return n.toFixed(0);
  if (abs >= 100) return n.toFixed(0);
  if (abs >= 10) return n.toFixed(1);
  return n.toFixed(2);
}
