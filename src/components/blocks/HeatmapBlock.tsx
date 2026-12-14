import { useEffect, useMemo, useRef } from "react";
import * as d3 from "d3";
import { Block } from "./Block";
import type { ParameterPayload } from "../../types/parameter";
import { useLang, useT } from "../../i18n/I18nProvider";
import { fmtNumber } from "../../lib/format";
import { countryName, paramName, pickLocalized } from "../../lib/localize-geo";
import { useMetricL10n } from "../../lib/metric-l10n";
import { Traced } from "../Traced";
import { useSourceTrace } from "../SourceTrace";

/**
 * Diverging heatmap (mapa de calor). Oxford-blue high → near-white mid → red low.
 * Numeric score printed on every cell in JetBrains Mono. Legend strip below.
 */

// Anchor mid near the (white) page background so at-median cells visually recede
// and only meaningfully-different values pop. LAB interpolation between the
// near-white midpoint and the saturated endpoints stays clean, no muddy midtones.
// Light-theme hexes hardcoded; dark mode deferred for JS color scales.
const COLOR_HIGH = "#11457e";   // Oxford blue (diverging positive)
const COLOR_MID = "#f5f7f9";    // near-white, sits a notch above --bg
const COLOR_LOW = "#b3251f";    // red (diverging negative / --bad)

export function HeatmapBlock({ payload }: { payload: ParameterPayload }) {
  const t = useT();
  const { lang } = useLang();
  const metric = useMetricL10n();
  const trace = useSourceTrace();
  const mapRef = useRef<HTMLDivElement>(null);
  const fallbackRef = useRef<SVGSVGElement>(null);

  // The payload's `geography_label`, `parameter_label` and `indicators[].label/unit` are
  // ES-only in every baked cell, so the subtitle, the source-trace drawer and the legend
  // all read Spanish to an EN/PT reader. Rebuild them from the localized registries
  // (ES fallback is built into every resolver), never from the raw payload string.
  const primary = payload.indicators[0];
  const { label: primaryLabel, unit: primaryUnitRaw } = metric(
    primary?.id ?? "",
    primary?.label ?? "",
    primary?.unit ?? "",
  );
  const primaryUnit = primaryUnitRaw || undefined;
  // ES base stays the baked string (only `trabajo-economia` diverges from the registry, and
  // the Spanish string stays the baked one); EN/PT read the registry sibling.
  const parameterLabel = pickLocalized(
    {
      label: payload.parameter_label,
      label_en: paramName(payload.parameter, "en"),
      label_pt: paramName(payload.parameter, "pt"),
    },
    "label",
    lang,
  );
  const iso3 = /^[A-Z]{3}$/.test(payload.geography_id) ? payload.geography_id : "";
  const geographyLabel =
    (iso3 && countryName(iso3, lang)) ||
    (payload.geography_id === "LATAM" ? t("atlas.region_title") : "") ||
    payload.geography_label ||
    payload.geography_id;

  // Lower-is-better indicators flip the diverging direction so green always
  // marks "doing well" regardless of metric polarity.
  const goodDirection = payload.indicators[0]?.good_direction ?? "up";
  const lowerIsBetter = goodDirection === "down";

  const { domain, mid } = useMemo(() => {
    const vs = payload.heatmap.map((d) => d.value).filter((v): v is number => v != null);
    if (!vs.length) return { domain: [0, 1] as [number, number], mid: 0.5 };
    const lo = d3.min(vs) ?? 0;
    const hi = d3.max(vs) ?? 1;
    const m = d3.median(vs) ?? (lo + hi) / 2;
    return { domain: [lo, hi] as [number, number], mid: m };
  }, [payload.heatmap]);

  useEffect(() => {
    const svg = fallbackRef.current;
    if (!svg) return;
    while (svg.firstChild) svg.removeChild(svg.firstChild);

    const data = [...payload.heatmap].sort((a, b) => {
      const ca = a.country_id ?? a.geography_id;
      const cb = b.country_id ?? b.geography_id;
      if (ca !== cb) return ca.localeCompare(cb);
      return (a.label ?? a.geography_id).localeCompare(b.label ?? b.geography_id);
    });
    const indicatorLabel = primaryLabel || parameterLabel;
    const indicatorUnit = primaryUnit;
    const singleCountry = new Set(data.map((d) => d.country_id ?? d.geography_id)).size === 1;
    const width = svg.clientWidth || 880;
    const cols = data.length <= 4 ? data.length : data.length <= 8 ? 4 : 5;
    const rows = Math.ceil(data.length / cols);
    const cellW = width / cols;
    const cellH = data.length <= 8 ? 84 : 70;
    const height = rows * cellH;
    const PAD_X = 12;
    const PAD_TOP = 16;
    const PAD_BOT = 14;

    const scale = makeDivergingScale(domain[0], mid, domain[1], lowerIsBetter);

    const root = d3.select(svg).attr("viewBox", `0 0 ${width} ${height}`);

    const cell = root
      .selectAll("g.cell")
      .data(data)
      .enter()
      .append("g")
      .attr("class", "cell")
      .attr(
        "transform",
        (_, i) => `translate(${(i % cols) * cellW},${Math.floor(i / cols) * cellH})`,
      )
      .style("cursor", (d) => (d.value == null ? "default" : "pointer"))
      .on("click", (_event, d) => {
        if (d.value == null) return;
        trace.open({
          value: fmtNumber(d.value), // @traced-axis passed to source-trace drawer with citationId
          unit: indicatorUnit,
          geography: d.label ?? d.geography_id,
          citationId: d.citation_id,
          label: indicatorLabel,
        });
      });

    cell
      .append("rect")
      .attr("width", cellW - 4)
      .attr("height", cellH - 4)
      .attr("rx", 3)
      .attr("fill", (d) => (d.value == null ? "var(--color-paper)" : scale(d.value)))
      .attr("fill-opacity", (d) => (d.value == null ? 1 : 0.96))
      .attr("stroke", (d) =>
        d.geography_id === payload.geography_id || d.country_id === payload.geography_id
          ? "var(--color-accent)"
          : "var(--color-line)",
      )
      .attr("stroke-width", (d) =>
        d.geography_id === payload.geography_id || d.country_id === payload.geography_id ? 2 : 1,
      )
      .attr("stroke-dasharray", (d) => (d.value == null ? "3 3" : null));

    // Country code chip (top-right) — hidden in single-country views to drop noise
    if (!singleCountry) {
      cell
        .filter((d) => d.value != null)
        .append("text")
        .attr("x", cellW - PAD_X)
        .attr("y", PAD_TOP)
        .attr("text-anchor", "end")
        .attr("font-family", "var(--font-mono)")
        .attr("font-size", 9)
        .attr("letter-spacing", "0.12em")
        .attr("fill", (d) => textInkOn(d.value, scale))
        .attr("fill-opacity", 0.55)
        .text((d) => (d.country_id ?? "").toUpperCase());
    }

    // State name (top-left, wraps)
    cell.each(function (d) {
      const g = d3.select(this);
      const label = d.label ?? d.geography_id;
      const reservedRight = singleCountry || d.value == null ? PAD_X : PAD_X + 22;
      const maxCharsPerLine = Math.max(8, Math.floor((cellW - PAD_X - reservedRight) / 6.2));
      const lines = wrapLabel(label, maxCharsPerLine, 2);
      lines.forEach((line, i) => {
        g.append("text")
          .attr("x", PAD_X)
          .attr("y", PAD_TOP + i * 13)
          .attr("font-family", "var(--font-mono)")
          .attr("font-size", 12)
          .attr("fill", d.value == null ? "var(--color-ink-mute)" : textInkOn(d.value, scale))
          .text(line);
      });
    });

    // Numeric score (bottom-right, JetBrains Mono, tabular) — the focal point
    cell
      .filter((d) => d.value != null)
      .append("text")
      .attr("x", cellW - PAD_X)
      .attr("y", cellH - PAD_BOT)
      .attr("text-anchor", "end")
      .attr("font-family", "var(--font-mono)")
      .attr("font-size", 14)
      .attr("font-variant-numeric", "tabular-nums")
      .attr("font-weight", 600)
      .attr("fill", (d) => textInkOn(d.value, scale))
      .text((d) => fmtNumber(d.value as number));

    // Empty-cell marker — small italic "sin dato", clearly distinct from a zero
    cell
      .filter((d) => d.value == null)
      .append("text")
      .attr("x", cellW - PAD_X)
      .attr("y", cellH - PAD_BOT)
      .attr("text-anchor", "end")
      .attr("font-family", "var(--font-mono)")
      .attr("font-size", 10)
      .attr("font-style", "italic")
      .attr("fill", "var(--color-ink-dim)")
      .text(t("components-blocks-HeatmapBlock.no_data"));
  }, [t, payload.heatmap, payload.geography_id, primaryLabel, primaryUnit, parameterLabel, trace, domain, mid, lowerIsBetter]);

  const stateCount = payload.heatmap.length;
  const countryIds = new Set(payload.heatmap.map((d) => d.country_id ?? d.geography_id));
  const subtitle = payload.geography_level === "state"
    ? t("block.heatmap.state")
    : countryIds.size === 1
      ? t("components-blocks-HeatmapBlock.subtitle_single_country", { count: stateCount, geography: geographyLabel })
      : t("components-blocks-HeatmapBlock.subtitle_multi_country", { count: stateCount, countries: countryIds.size });

  return (
    <Block title={t("block.heatmap.title")} subtitle={subtitle}>
      <div ref={mapRef} className="hidden" data-futuros-mapbox-target="parameter-heatmap" />
      {payload.geography_level === "state" ? (
        <NeighborStrip payload={payload} parameterLabel={parameterLabel} />
      ) : (
        <>
          <svg
            ref={fallbackRef}
            className="w-full"
            preserveAspectRatio="xMinYMin meet"
            style={{ height: "auto" }}
          />
          <HeatmapLegend
            lo={domain[0]}
            mid={mid}
            hi={domain[1]}
            unit={primaryUnit}
            lowerIsBetter={lowerIsBetter}
          />
        </>
      )}
    </Block>
  );
}

/**
 * Diverging scale anchored on the cohort median: values on the "good" side of
 * the median bleed toward COLOR_HIGH (green), values on the "bad" side bleed
 * toward COLOR_LOW (ochre). Mid value sits at neutral grey.
 */
function makeDivergingScale(lo: number, mid: number, hi: number, lowerIsBetter: boolean) {
  const good = lowerIsBetter ? COLOR_HIGH : COLOR_HIGH;
  const bad = lowerIsBetter ? COLOR_LOW : COLOR_LOW;
  // If lowerIsBetter, "good" cluster is below mid, "bad" cluster is above.
  // Otherwise the reverse.
  const lowSideGood = lowerIsBetter;
  return (v: number) => {
    if (!Number.isFinite(v)) return COLOR_MID;
    if (v === mid || lo === hi) return COLOR_MID;
    if (v < mid) {
      const t = lo === mid ? 1 : (mid - v) / (mid - lo);
      const target = lowSideGood ? good : bad;
      return d3.interpolateLab(COLOR_MID, target)(clamp01(t));
    }
    const t = hi === mid ? 1 : (v - mid) / (hi - mid);
    const target = lowSideGood ? bad : good;
    return d3.interpolateLab(COLOR_MID, target)(clamp01(t));
  };
}

function clamp01(n: number) { return n < 0 ? 0 : n > 1 ? 1 : n; }

/**
 * Pick legible ink color for text on top of a cell. Uses naive luminance check.
 */
function textInkOn(value: number | null, scale: (v: number) => string): string {
  if (value == null) return "var(--color-ink)";
  const hex = scale(value);
  // Convert color to luminance; if dark, return light ink; if light, dark ink.
  const rgb = d3.rgb(hex);
  if (!rgb) return "var(--color-ink)";
  const lum = (0.2126 * rgb.r + 0.7152 * rgb.g + 0.0722 * rgb.b) / 255;
  return lum < 0.55 ? "#f5f7f9" : "#12151a";
}

function HeatmapLegend({
  lo,
  mid,
  hi,
  unit,
  lowerIsBetter,
}: {
  lo: number;
  mid: number;
  hi: number;
  unit?: string;
  lowerIsBetter: boolean;
}) {
  const t = useT();
  // Stops mirror the diverging scale used in the grid. When lowerIsBetter,
  // green sits on the left (low end) — otherwise on the right.
  const gradient = lowerIsBetter
    ? `linear-gradient(to right, ${COLOR_HIGH}, ${COLOR_MID} 50%, ${COLOR_LOW})`
    : `linear-gradient(to right, ${COLOR_LOW}, ${COLOR_MID} 50%, ${COLOR_HIGH})`;
  const fmtTick = (n: number) => `${fmtNumber(n)}${unit ? ` ${unit}` : ""}`; // @traced-axis legend ticks
  const leftLabel = lowerIsBetter ? t("components-blocks-HeatmapBlock.legend_better") : t("components-blocks-HeatmapBlock.legend_lagging");
  const rightLabel = lowerIsBetter ? t("components-blocks-HeatmapBlock.legend_lagging") : t("components-blocks-HeatmapBlock.legend_better");
  return (
    <div className="mt-4 select-none">
      <div className="relative">
        <div
          className="h-1.5 rounded-[2px]"
          style={{ background: gradient }}
          aria-hidden
        />
        {/* Median tick — gradient is anchored mid-at-50%, so the visual midpoint
            corresponds to the median value regardless of where it sits in [lo, hi]. */}
        <div
          className="absolute top-[-2px] left-1/2 -translate-x-1/2 h-[10px] w-px bg-[var(--color-ink-mute)]"
          aria-hidden
        />
      </div>
      <div className="mt-2 grid grid-cols-3 items-center font-mono text-[10px] text-[var(--color-ink-mute)]">
        <span className="text-left tabular-nums">
          {fmtTick(lo)} <span className="text-[var(--color-ink-dim)]">· {leftLabel}</span>
        </span>
        <span className="text-center tabular-nums">
          {fmtTick(mid)} <span className="text-[var(--color-ink-dim)]">· {t("components-blocks-HeatmapBlock.legend_median")}</span>
        </span>
        <span className="text-right tabular-nums">
          {fmtTick(hi)} <span className="text-[var(--color-ink-dim)]">· {rightLabel}</span>
        </span>
      </div>
    </div>
  );
}

// Greedy word-wrap that keeps a label within `maxLines` lines of `maxChars`.
function wrapLabel(label: string, maxChars: number, maxLines: number): string[] {
  const words = label.split(/\s+/);
  const lines: string[] = [];
  let current = "";
  for (const w of words) {
    const candidate = current ? `${current} ${w}` : w;
    if (candidate.length <= maxChars) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = w;
      if (lines.length >= maxLines) break;
    }
  }
  if (current && lines.length < maxLines) lines.push(current);
  if (lines.length === maxLines) {
    const last = lines[maxLines - 1];
    if (last.length > maxChars) lines[maxLines - 1] = last.slice(0, maxChars - 1) + "…";
  }
  return lines;
}

function NeighborStrip({
  payload,
  parameterLabel,
}: {
  payload: ParameterPayload;
  // Localized upstream — payload.parameter_label is ES-only, and this string is what the
  // source-trace drawer shows as the metric name.
  parameterLabel: string;
}) {
  const data = payload.heatmap.slice(0, 8);
  return (
    <div className="flex gap-2 overflow-x-auto scroll-thin pb-2">
      {data.map((d) => (
        <div
          key={d.geography_id}
          className={`panel-soft p-3 min-w-[110px] text-xs ${d.geography_id === payload.geography_id ? "border-accent" : ""}`}
        >
          <div className="font-mono text-ink-mute mb-1">{d.geography_id}</div>
          <div className="text-base font-mono text-ink">
            <Traced
              cite={d.citation_id}
              display={fmtNumber(d.value)}
              geography={d.geography_id}
              label={parameterLabel}
            />
          </div>
        </div>
      ))}
    </div>
  );
}
