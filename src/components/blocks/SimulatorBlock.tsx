import { useEffect, useMemo, useRef, useState } from "react";
import * as d3 from "d3";
import { Block } from "./Block";
import type { ParameterPayload, SimulatorSpec } from "../../types/parameter";
import { useT, useLang } from "../../i18n/I18nProvider";
import { saveScenario, streamNarrative } from "../../lib/api";
import { fmtNumber } from "../../lib/format";
import { useMetricL10n } from "../../lib/metric-l10n";
import { MarkdownWithCitations } from "../citations/CitationChip";

interface MonteCarloResult {
  byKpi: Record<string, number[]>;        // 1000 samples
  meanByKpi: Record<string, number>;
  pctByKpi: Record<string, [number, number, number]>; // p10, p50, p90
}

export function SimulatorBlock({ payload }: { payload: ParameterPayload }) {
  const t = useT();
  const { lang } = useLang();
  const sim = payload.simulator;
  const [values, setValues] = useState<Record<string, number>>(
    () => Object.fromEntries(sim.sliders.map((s) => [s.id, s.default]))
  );
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<MonteCarloResult | null>(null);
  const [narrative, setNarrative] = useState<string>("");
  const [narrating, setNarrating] = useState(false);
  const [savedId, setSavedId] = useState<string | null>(null);

  // EN/PT overlay: the parameter payload carries canonical ES slider/KPI labels
  // only; the metrics registry supplies label_en/label_pt per metric id.
  const l10n = useMetricL10n();
  const sliders = useMemo(
    () =>
      sim.sliders.map((s) => {
        const { label, unit } = l10n(s.id, s.label, s.unit);
        return label === s.label && unit === s.unit ? s : { ...s, label, unit };
      }),
    [sim, l10n],
  );
  const kpis = useMemo(
    () =>
      sim.kpis.map((k) => {
        const { label, unit } = l10n(k.id, k.label, k.unit);
        return label === k.label && unit === k.unit ? k : { ...k, label, unit };
      }),
    [sim, l10n],
  );

  // run Monte Carlo when sliders change (debounced)
  useEffect(() => {
    setRunning(true);
    const handle = setTimeout(() => {
      const r = runMonteCarlo(sim, values, payload.indicators[0]?.value ?? 0);
      setResult(r);
      setRunning(false);
    }, 120);
    return () => clearTimeout(handle);
  }, [values, sim, payload.indicators]);

  const handleNarrate = async () => {
    setNarrating(true);
    setNarrative("");
    try {
      for await (const tok of streamNarrative({
        parameter: payload.parameter,
        geography_id: payload.geography_id,
        intent: "narrate-scenario",
        inputs: values,
        citations: payload.citations.map((c) => c.id),
        lang,
      })) {
        setNarrative((prev) => prev + tok);
      }
    } finally {
      setNarrating(false);
    }
  };

  const handleSave = async () => {
    const anonId = getOrCreateAnonId();
    const r = await saveScenario({
      anon_id: anonId,
      parameter: payload.parameter,
      geography_id: payload.geography_id,
      inputs: values,
      generated_at: new Date().toISOString(),
    });
    setSavedId(r.id);
  };

  return (
    <Block
      title={t("block.simulator.title")}
      subtitle={t("block.simulator.subtitle", { sliders: sim.sliders.length, kpis: sim.kpis.length })}
    >
      <div className="mb-4 flex flex-col gap-2">
        <p className="text-xs text-ink-mute leading-relaxed max-w-[68ch]">
          {t("block.simulator.caption")}
        </p>
        <ModelNoteChip
          label={t("block.simulator.model_note.label")}
          tip={t("block.simulator.model_note.tip")}
        />
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_320px] gap-5 items-start">
        <div className="space-y-5 min-w-0">
          <section>
            <SectionLabel tip={t("block.simulator.tip.levers")}>{t("block.simulator.section.levers")}</SectionLabel>
            <div className="space-y-2">
              {sliders.map((s) => (
                <SliderRow
                  key={s.id}
                  slider={s}
                  value={values[s.id]}
                  onChange={(v) => setValues((prev) => ({ ...prev, [s.id]: v }))}
                />
              ))}
            </div>
          </section>

          <DistributionCharts result={result} kpis={kpis} t={t} />

          <div className="flex items-center gap-2 flex-wrap">
            <button
              onClick={handleNarrate}
              disabled={narrating}
              className="px-3 py-1.5 text-xs font-mono rounded border border-accent/40 text-accent bg-accent-soft hover:bg-accent-soft/80 disabled:opacity-50"
            >
              {narrating ? t("block.simulator.narrating") : t("block.simulator.narrate")}
            </button>
            <button
              onClick={handleSave}
              className="px-3 py-1.5 text-xs font-mono rounded border border-line text-ink-mute hover:text-ink hover:border-ink-mute"
            >
              {savedId ? t("block.simulator.saved") : t("block.simulator.save")}
            </button>
            {savedId && <span className="text-xs text-ink-dim font-mono">id: {savedId.slice(0, 8)}…</span>}
          </div>

          {(narrative || narrating) && (
            <div className="panel-soft p-4">
              <div className="text-xs text-ink-mute uppercase tracking-wide mb-2">{t("blocks.sim.narrative_generated")}</div>
              {narrating && !narrative && (
                <div className="text-xs text-ink-mute font-mono">
                  <span className="inline-block animate-pulse">▌</span> {t("blocks.sim.generating")}
                </div>
              )}
              <MarkdownWithCitations source={narrative + (narrating ? "▌" : "")} />
            </div>
          )}
        </div>

        <section className="lg:sticky lg:top-4">
          <SectionLabel tip={t("block.simulator.tip.kpis")}>{t("block.simulator.section.kpis")}</SectionLabel>
          <div className="grid grid-cols-1 gap-3">
            {kpis.map((k) => (
              <KpiCard
                key={k.id}
                label={k.label}
                unit={k.unit}
                baseline={k.baseline}
                result={result?.pctByKpi[k.id]}
                loading={running}
                baselineLabel={t("block.simulator.baseline")}
              />
            ))}
          </div>
        </section>
      </div>
    </Block>
  );
}

function SectionLabel({ children, tip }: { children: React.ReactNode; tip?: string }) {
  return (
    <div className="flex items-center gap-1.5 mb-2">
      <span className="text-[10px] text-ink-mute uppercase tracking-[0.16em] font-mono">
        {children}
      </span>
      {tip && <InfoDot tip={tip} />}
    </div>
  );
}

/** Small hoverable "i" that surfaces a plain-language tooltip via the native
 * title attribute (same accessible, dependency-free approach as the rest of
 * the app's help affordances). */
function InfoDot({ tip }: { tip: string }) {
  return (
    <span
      title={tip}
      aria-label={tip}
      role="note"
      tabIndex={0}
      className="inline-flex h-3 w-3 items-center justify-center rounded-full border border-line text-[8px] leading-none font-mono text-ink-dim cursor-help select-none hover:border-ink-mute hover:text-ink-mute"
    >
      i
    </span>
  );
}

/**
 * Advisory pill stating, in plain language, that the projections are a stylized
 * elasticity sketch — not a calibrated causal forecast. Borrows the warning tone
 * from StateDetailDrawer's ModeledEstimateChip so a projection is never mistaken
 * for a measurement.
 */
function ModelNoteChip({ label, tip }: { label: string; tip: string }) {
  return (
    <span
      title={tip}
      aria-label={tip}
      role="note"
      tabIndex={0}
      className="inline-flex items-center self-start font-mono text-[9px] tracking-[0.08em] uppercase rounded-[2px] px-1.5 py-[1px] whitespace-nowrap cursor-help"
      style={{
        color: "var(--warn)",
        background: "color-mix(in srgb, var(--warn) 12%, transparent)",
        border: "1px solid color-mix(in srgb, var(--warn) 38%, transparent)",
      }}
    >
      {label}
    </span>
  );
}

function SliderRow({
  slider,
  value,
  onChange,
}: {
  slider: SimulatorSpec["sliders"][number];
  value: number;
  onChange: (v: number) => void;
}) {
  return (
    <div className="grid grid-cols-[minmax(140px,1.1fr)_minmax(0,2fr)_minmax(72px,auto)] gap-3 items-center text-xs">
      <label className="text-ink-mute leading-tight" htmlFor={`sim-${slider.id}`}>
        {slider.label}
      </label>
      <input
        id={`sim-${slider.id}`}
        type="range"
        min={slider.min}
        max={slider.max}
        step={(slider.max - slider.min) / 100}
        value={value}
        onChange={(e) => onChange(+e.target.value)}
        className="accent-accent w-full"
      />
      <output className="text-right font-mono text-ink tabular-nums whitespace-nowrap">
        {/* @traced-sim user-input */}{fmtNumber(value)}
        {slider.unit && <span className="text-ink-dim ml-1">{slider.unit}</span>}
      </output>
    </div>
  );
}

function KpiCard({
  label,
  unit,
  baseline,
  result,
  loading,
  baselineLabel,
}: {
  label: string;
  unit: string;
  baseline: number;
  result: [number, number, number] | undefined;
  loading: boolean;
  baselineLabel: string;
}) {
  const median = result?.[1];
  const isPercent = /%/.test(unit ?? "");
  const deltaAbs = median != null ? median - baseline : null;
  const deltaStr =
    deltaAbs == null
      ? null
      : Math.abs(deltaAbs) < 0.005
        ? `±0${isPercent ? " pp" : unit ? " " + unit : ""}`
        : isPercent
          ? `${deltaAbs > 0 ? "+" : "−"}${Math.abs(deltaAbs).toFixed(1)} pp`
          : `${deltaAbs > 0 ? "+" : "−"}${fmtNumber(Math.abs(deltaAbs), unit) /* @traced-sim derived delta */}`;
  const deltaTone =
    deltaAbs == null || Math.abs(deltaAbs) < 0.005
      ? "text-ink-mute"
      : deltaAbs > 0
        ? "text-good"
        : "text-bad";
  return (
    <div className="panel-soft p-3 relative">
      {loading && <div className="absolute inset-0 skeleton opacity-50 rounded" />}
      <div className="text-xs text-ink-mute leading-tight mb-2 line-clamp-2 min-h-[2.4em]">{label}</div>
      <div className="flex items-baseline gap-2 flex-wrap">
        <span className="text-lg font-mono tabular-nums">
          {/* @traced-sim monte-carlo median */}{fmtNumber(median, unit)}
        </span>
        {deltaStr && (
          <span className={`text-xs font-mono tabular-nums whitespace-nowrap ${deltaTone}`}>
            {deltaStr}
          </span>
        )}
      </div>
      {result && (
        <div className="mt-1.5 space-y-0.5">
          <div className="text-[10px] text-ink-dim font-mono tabular-nums">
            p10 {/* @traced-sim p10 */}{fmtNumber(result[0])} · p90 {/* @traced-sim p90 */}{fmtNumber(result[2])}
          </div>
          <div className="text-[10px] text-ink-dim font-mono tabular-nums">
            {baselineLabel} {/* @traced-sim baseline */}{fmtNumber(baseline, unit)}
          </div>
        </div>
      )}
    </div>
  );
}

function DistributionCharts({
  result,
  kpis,
  t,
}: {
  result: MonteCarloResult | null;
  kpis: { id: string; label: string; unit: string }[];
  t: (k: string, params?: Record<string, string | number>) => string;
}) {
  if (!result) return null;
  return (
    <section>
      <SectionLabel tip={t("block.simulator.tip.distributions")}>{t("block.simulator.section.distributions")}</SectionLabel>
      <div className="panel-soft p-3 space-y-3">
        {kpis.map((k) => (
          <DistributionRow
            key={k.id}
            label={k.label}
            unit={k.unit}
            samples={result.byKpi[k.id] ?? []}
            pct={result.pctByKpi[k.id]}
          />
        ))}
      </div>
    </section>
  );
}

function DistributionRow({
  label,
  unit,
  samples,
  pct,
}: {
  label: string;
  unit: string;
  samples: number[];
  pct: [number, number, number];
}) {
  const ref = useRef<SVGSVGElement>(null);
  useEffect(() => {
    const svg = ref.current;
    if (!svg) return;
    while (svg.firstChild) svg.removeChild(svg.firstChild);

    const W = svg.clientWidth || 600;
    const H = 56;
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    const root = d3.select(svg);
    const M = { left: 8, right: 8, top: 4, bottom: 14 };
    const plotH = H - M.top - M.bottom;

    const [lo, hi] = d3.extent(samples) as [number, number];
    if (lo == null || hi == null) return;
    const x = d3.scaleLinear().domain([lo, hi]).range([M.left, W - M.right]);
    const bins = d3.bin().domain(x.domain() as [number, number]).thresholds(40)(samples);
    const yMax = d3.max(bins, (b) => b.length) ?? 1;
    const y = d3.scaleLinear().domain([0, yMax]).range([M.top + plotH, M.top]);

    root
      .selectAll("rect.bin")
      .data(bins)
      .enter()
      .append("rect")
      .attr("class", "bin")
      .attr("x", (b) => x(b.x0 ?? 0))
      .attr("y", (b) => y(b.length))
      .attr("width", (b) => Math.max(1, x(b.x1 ?? 0) - x(b.x0 ?? 0) - 0.5))
      .attr("height", (b) => Math.max(0, M.top + plotH - y(b.length)))
      .attr("fill", "var(--color-accent)")
      .attr("fill-opacity", 0.6);

    const [p10, p50, p90] = pct;
    ([
      { v: p10, isMedian: false },
      { v: p50, isMedian: true },
      { v: p90, isMedian: false },
    ]).forEach(({ v, isMedian }) => {
      root
        .append("line")
        .attr("x1", x(v))
        .attr("x2", x(v))
        .attr("y1", M.top)
        .attr("y2", M.top + plotH)
        .attr("stroke", isMedian ? "var(--color-warn)" : "var(--color-line)")
        .attr("stroke-dasharray", isMedian ? "" : "2 2")
        .attr("stroke-opacity", isMedian ? 0.9 : 0.6);
    });

    // Axis ticks at min, median, max
    ([
      { v: lo, anchor: "start" as const },
      { v: p50, anchor: "middle" as const },
      { v: hi, anchor: "end" as const },
    ]).forEach(({ v, anchor }) => {
      root
        .append("text")
        .attr("x", x(v))
        .attr("y", H - 2)
        .attr("text-anchor", anchor)
        .attr("font-size", 9)
        .attr("fill", "var(--color-ink-3, #6d7380)")
        .attr("font-family", "var(--font-mono)")
        .text(formatTick(v, unit));
    });
  }, [samples, pct, unit]);

  return (
    <div>
      <div className="flex items-baseline justify-between gap-3 mb-1">
        <span className="text-xs text-ink-mute leading-tight">{label}</span>
        <span className="text-[10px] text-ink-dim font-mono tabular-nums whitespace-nowrap">
          p50 {/* @traced-sim distribution median tick */}{fmtNumber(pct[1], unit)}
        </span>
      </div>
      <svg ref={ref} className="w-full block" style={{ height: 56 }} />
    </div>
  );
}

function formatTick(v: number, unit: string): string {
  return fmtNumber(v, unit) /* @traced-axis chart axis tick */;
}

function getOrCreateAnonId(): string {
  const KEY = "futuros.anon_id";
  let id = localStorage.getItem(KEY);
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem(KEY, id);
  }
  return id;
}

/** Vectorized Monte Carlo. 1000 samples × N KPIs. Runs in <2s for typical specs. */
function runMonteCarlo(
  sim: SimulatorSpec,
  values: Record<string, number>,
  primaryBaseline: number
): MonteCarloResult {
  const N = 1000;
  const sliderArr = sim.sliders.map((s) => ({ id: s.id, weight: s.weight, val: values[s.id], range: s.max - s.min || 1 }));
  // weighted normalized signal (Σ w·(v-min)/range)
  const signal = sliderArr.reduce((acc, s) => acc + s.weight * ((s.val - sim.sliders.find((x) => x.id === s.id)!.min) / s.range), 0);

  const byKpi: Record<string, number[]> = {};
  sim.kpis.forEach((k) => (byKpi[k.id] = []));

  const baselineForKpi = (kpiId: string) => {
    if (kpiId === "primary-indicator") return primaryBaseline;
    const k = sim.kpis.find((x) => x.id === kpiId);
    return k?.baseline ?? 0;
  };

  for (let i = 0; i < N; i++) {
    const noise = gaussian() * 0.1;
    sim.kpis.forEach((k) => {
      const baseline = baselineForKpi(k.id);
      let sample: number;
      if (k.id === "fiscal-cost") {
        // cost grows with public spend slider
        const ps = values["public-spend"] ?? 0;
        sample = ps * (1 + 0.2 * (signal + noise));
      } else if (k.id === "equity-index") {
        const civ = (values["civil-society-share"] ?? 0) / 100;
        sample = Math.max(0, Math.min(1, baseline + 0.3 * civ + 0.05 * signal + noise * 0.05));
      } else {
        // primary indicator — moves with weighted signal
        sample = baseline * (1 + 0.25 * signal + noise);
      }
      // Clamp percent-unit KPIs to [0, 100]: the model is multiplicative and can
      // overshoot a saturated baseline (e.g. acceso a electricidad already at 100%).
      if (/%/.test(k.unit ?? "")) sample = Math.max(0, Math.min(100, sample));
      byKpi[k.id].push(sample);
    });
  }

  const pctByKpi: Record<string, [number, number, number]> = {};
  const meanByKpi: Record<string, number> = {};
  sim.kpis.forEach((k) => {
    const sorted = byKpi[k.id].slice().sort((a, b) => a - b);
    pctByKpi[k.id] = [
      sorted[Math.floor(N * 0.1)],
      sorted[Math.floor(N * 0.5)],
      sorted[Math.floor(N * 0.9)],
    ];
    meanByKpi[k.id] = sorted.reduce((a, b) => a + b, 0) / N;
  });

  return { byKpi, pctByKpi, meanByKpi };
}

function gaussian(): number {
  // Box-Muller
  const u = 1 - Math.random();
  const v = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}
