import { useEffect, useMemo, useRef, useState } from "react";
import * as d3 from "d3";
import { useT, useLang } from "@/i18n/I18nProvider";
import { TopNav } from "@/components/TopNav";
import { ChartRange } from "@/components/charts/ChartRange";
import { formatDateRange } from "@/lib/chart-range";

interface Forecast {
  id: string;
  made_on: string;
  resolves_on: string;
  horizon_months: number;
  category: string;
  prediction_es: string;
  prediction_en: string;
  prediction_pt: string;
  confidence: number;
  state: "open" | "resolved-correct" | "resolved-wrong";
  resolved_at?: string;
  evidence_url: string;
  geography: string;
  /** True for rows from the retroactively-authored seed file — methodology examples, not a real track record. */
  illustrative?: boolean;
}

// The live forecast shape (open, time-bound, falsifiable).
interface PulseForecast {
  id: string;
  parameter: string;
  geography_iso: string;
  prediction_es: string;
  prediction_en: string;
  prediction_pt?: string;
  direction: string;
  horizon_days: number;
  issued_at: string;
  resolves_at: string;
  confidence: number;
  citations?: string[];
}

interface PulsePayload {
  generated_at?: string;
  count?: number;
  forecasts?: PulseForecast[];
}

interface SeedPayload {
  predictions?: Forecast[];
  illustrative?: boolean;
}

function categoryFromParameter(p: string): string {
  // Map the forecast parameter slugs onto our 5 score categories.
  if (p.startsWith("trabajo")) return "capital";
  if (p.startsWith("medio-ambiente")) return "energy";
  if (p.startsWith("infraestructura")) return "compute";
  if (p.startsWith("seguridad") || p.startsWith("gobernanza")) return "policy";
  if (p.startsWith("educacion") || p.startsWith("salud")) return "talent";
  if (p.startsWith("innovacion")) return "policy";
  return "policy";
}

function normalizePulse(p: PulseForecast): Forecast {
  return {
    id: p.id,
    made_on: p.issued_at.slice(0, 10),
    resolves_on: p.resolves_at.slice(0, 10),
    horizon_months: Math.max(1, Math.round(p.horizon_days / 30)),
    category: categoryFromParameter(p.parameter),
    prediction_es: p.prediction_es,
    prediction_en: p.prediction_en,
    prediction_pt: p.prediction_pt ?? p.prediction_es,
    confidence: p.confidence,
    state: "open",
    evidence_url: `/atlas?country=${p.geography_iso}`,
    geography: p.geography_iso,
  };
}

function brierScore(forecasts: Forecast[]): number | null {
  const resolved = forecasts.filter((f) => f.state !== "open");
  if (!resolved.length) return null;
  let sum = 0;
  for (const f of resolved) {
    const o = f.state === "resolved-correct" ? 1 : 0;
    sum += (f.confidence - o) ** 2;
  }
  return sum / resolved.length;
}

function calibrationBins(forecasts: Forecast[]) {
  const resolved = forecasts.filter((f) => f.state !== "open");
  // 5 bins: 0–0.2, 0.2–0.4, 0.4–0.6, 0.6–0.8, 0.8–1.0
  const bins = [0.1, 0.3, 0.5, 0.7, 0.9].map((mid) => ({
    mid,
    n: 0,
    hits: 0,
  }));
  for (const f of resolved) {
    const idx = Math.min(4, Math.floor(f.confidence * 5));
    bins[idx].n += 1;
    if (f.state === "resolved-correct") bins[idx].hits += 1;
  }
  return bins.map((b) => ({
    ...b,
    observed: b.n > 0 ? b.hits / b.n : null,
  }));
}

function hitRateByHorizon(forecasts: Forecast[]) {
  const resolved = forecasts.filter((f) => f.state !== "open");
  // Buckets: ≤6, 7–9, 10–12, 13–15, ≥16
  const buckets = [
    { label: "≤6", lo: 0, hi: 6, n: 0, hits: 0 },
    { label: "7–9", lo: 7, hi: 9, n: 0, hits: 0 },
    { label: "10–12", lo: 10, hi: 12, n: 0, hits: 0 },
    { label: "13–15", lo: 13, hi: 15, n: 0, hits: 0 },
    { label: "≥16", lo: 16, hi: 1000, n: 0, hits: 0 },
  ];
  for (const f of resolved) {
    const b = buckets.find((x) => f.horizon_months >= x.lo && f.horizon_months <= x.hi);
    if (!b) continue;
    b.n += 1;
    if (f.state === "resolved-correct") b.hits += 1;
  }
  return buckets.map((b) => ({
    label: b.label,
    n: b.n,
    rate: b.n > 0 ? b.hits / b.n : 0,
  }));
}

function hitRateByCategory(forecasts: Forecast[]) {
  const resolved = forecasts.filter((f) => f.state !== "open");
  const cats = ["compute", "policy", "energy", "talent", "capital"] as const;
  return cats.map((cat) => {
    const inCat = resolved.filter((f) => f.category === cat);
    const hits = inCat.filter((f) => f.state === "resolved-correct").length;
    return {
      label: cat,
      n: inCat.length,
      rate: inCat.length > 0 ? hits / inCat.length : 0,
    };
  });
}

export function ForesightPage() {
  const t = useT();
  const { lang } = useLang();
  const [forecasts, setForecasts] = useState<Forecast[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    Promise.all([
      fetch("/data/pulse/predictions-seed.json")
        .then((r) => (r.ok ? r.json() : Promise.resolve({} as SeedPayload)))
        .catch(() => ({} as SeedPayload)),
      fetch("/data/pulse/forecasts.json")
        .then((r) => (r.ok ? r.json() : Promise.resolve({} as PulsePayload)))
        .catch(() => ({} as PulsePayload)),
    ])
      .then(([seed, pulse]: [SeedPayload, PulsePayload]) => {
        if (!alive) return;
        const seedIsIllustrative = seed.illustrative === true;
        const seedList = (Array.isArray(seed.predictions) ? seed.predictions : []).map((f) => ({
          ...f,
          illustrative: seedIsIllustrative || f.illustrative === true,
        }));
        const pulseList = Array.isArray(pulse.forecasts) ? pulse.forecasts.map(normalizePulse) : [];
        // De-dupe by id (seed wins).
        const ids = new Set(seedList.map((f) => f.id));
        const merged = [...seedList, ...pulseList.filter((f) => !ids.has(f.id))];
        setForecasts(merged);
        setLoaded(true);
      })
      .catch((e) => alive && setError(String(e)));
    return () => {
      alive = false;
    };
  }, []);

  const data = loaded ? { predictions: forecasts } : null;
  const brier = useMemo(() => brierScore(forecasts), [forecasts]);
  const calBins = useMemo(() => calibrationBins(forecasts), [forecasts]);
  const horizonData = useMemo(() => hitRateByHorizon(forecasts), [forecasts]);
  const categoryData = useMemo(() => hitRateByCategory(forecasts), [forecasts]);

  const resolvedCount = forecasts.filter((f) => f.state !== "open").length;
  const openCount = forecasts.filter((f) => f.state === "open").length;
  const hitCount = forecasts.filter((f) => f.state === "resolved-correct").length;

  // Windows the charts analyze: scored charts run over RESOLVED forecasts; the
  // recent table covers every forecast. Captioned so the period is explicit.
  const scoredRange = useMemo(
    () => formatDateRange(forecasts.filter((f) => f.state !== "open").map((f) => f.made_on)),
    [forecasts],
  );
  const allRange = useMemo(() => formatDateRange(forecasts.map((f) => f.made_on)), [forecasts]);

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--ink)]">
      <TopNav crumb={t("nav.foresight")} />

      <main className="max-w-[1200px] mx-auto px-6 py-10">
        <h1 className="text-3xl md:text-4xl font-bold tracking-tight mb-3">{t("foresight.title")}</h1>
        <p className="text-[var(--ink-2)] max-w-3xl mb-6 leading-relaxed">{t("foresight.subtitle")}</p>

        {forecasts.some((f) => f.illustrative) && (
          <div
            className="mb-8 border border-[var(--warn)]/50 bg-[var(--warn-soft)]/30 p-4 max-w-3xl"
            role="note"
          >
            <div className="font-mono text-[11px] uppercase tracking-[0.2em] text-[var(--warn)] mb-1.5">
              {t("foresight.banner.title")}
            </div>
            <p className="text-[13px] leading-6 text-[var(--ink-2)]">{t("foresight.banner.body")}</p>
          </div>
        )}

        {error && <div className="text-[var(--bad)] mb-6">{t("routes-foresight.error_prefix")}: {error}</div>}
        {!data && !error && <div className="kicker">{t("common.loading")}</div>}

        {data && (
          <>
            <KpiRow
              brier={brier}
              hitRate={resolvedCount ? hitCount / resolvedCount : null}
              resolved={resolvedCount}
              open={openCount}
              t={t}
            />

            <Section title={t("foresight.section.calibration")} help={t("foresight.section.calibration.help")} range={scoredRange}>
              <CalibrationChart bins={calBins} t={t} />
            </Section>

            <div className="grid md:grid-cols-2 gap-8 mt-10">
              <Section title={t("foresight.section.horizon")} range={scoredRange}>
                <BarChart
                  data={horizonData}
                  xLabel={t("foresight.x.horizon")}
                  yLabel={t("foresight.y.hit_rate")}
                />
              </Section>
              <Section title={t("foresight.section.category")} range={scoredRange}>
                <BarChart
                  data={categoryData}
                  xLabel={t("common.parameter")}
                  yLabel={t("foresight.y.hit_rate")}
                />
              </Section>
            </div>

            <Section title={t("foresight.section.recent")} range={allRange}>
              <ForecastsTable forecasts={forecasts} lang={lang} t={t} />
            </Section>

            <section className="mt-14 border-t border-[var(--hairline)] pt-8">
              <div className="kicker mb-2 text-[var(--accent)]">{t("foresight.publish_failures.title")}</div>
              <p className="text-[var(--ink-2)] max-w-3xl leading-relaxed">
                {t("common.publish_failures.note")}
              </p>
            </section>
          </>
        )}
      </main>

      <footer className="border-t border-[var(--hairline)] mt-16 px-6 py-4 kicker">
        {t("footer.nonalignment")}
      </footer>
    </div>
  );
}

function Section({ title, help, range, children }: { title: string; help?: string; range?: string; children: React.ReactNode }) {
  const t = useT();
  return (
    <section className="mt-10">
      <div className="flex items-baseline justify-between gap-3 flex-wrap mb-1">
        <h2 className="font-mono text-[12px] tracking-[0.22em] uppercase text-[var(--ink-2)]">{title}</h2>
        {range && <ChartRange range={range} prefix={t("routes-foresight.range_prefix")} />}
      </div>
      {help && <p className="text-[13px] text-[var(--ink-3)] mb-3">{help}</p>}
      <div className="border border-[var(--hairline)] bg-[var(--paper)] p-5">{children}</div>
    </section>
  );
}

function KpiRow({
  brier,
  hitRate,
  resolved,
  open,
  t,
}: {
  brier: number | null;
  hitRate: number | null;
  resolved: number;
  open: number;
  t: (k: string) => string;
}) {
  return (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6">
      <Kpi
        label={t("foresight.kpi.brier")}
        value={brier == null ? "—" : brier.toFixed(3)}
        help={t("foresight.kpi.brier.help")}
        accent
      />
      <Kpi
        label={t("foresight.kpi.hit_rate")}
        value={hitRate == null ? "—" : `${(hitRate * 100).toFixed(0)}%`}
      />
      <Kpi label={t("foresight.kpi.resolved")} value={`${resolved}`} />
      <Kpi label={t("foresight.kpi.open")} value={`${open}`} />
    </div>
  );
}

function Kpi({ label, value, help, accent }: { label: string; value: string; help?: string; accent?: boolean }) {
  return (
    <div className="border border-[var(--hairline)] bg-[var(--paper)] p-4">
      <div className="kicker">{label}</div>
      <div className={`text-2xl font-mono mt-1 ${accent ? "text-[var(--accent)]" : "text-[var(--ink)]"}`}>{value}</div>
      {help && <div className="text-[11px] text-[var(--ink-3)] mt-1">{help}</div>}
    </div>
  );
}

function CalibrationChart({
  bins,
  t,
}: {
  bins: { mid: number; n: number; hits: number; observed: number | null }[];
  t: (k: string) => string;
}) {
  const ref = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    if (!ref.current) return;
    const svg = d3.select(ref.current);
    svg.selectAll("*").remove();

    const W = 540;
    const H = 320;
    const M = { top: 18, right: 18, bottom: 38, left: 46 };
    const w = W - M.left - M.right;
    const h = H - M.top - M.bottom;

    const x = d3.scaleLinear().domain([0, 1]).range([0, w]);
    const y = d3.scaleLinear().domain([0, 1]).range([h, 0]);

    const g = svg.attr("viewBox", `0 0 ${W} ${H}`).append("g").attr("transform", `translate(${M.left},${M.top})`);

    // Axes
    const axisStroke = "#d6dae0";
    g.append("g")
      .attr("transform", `translate(0,${h})`)
      .call(d3.axisBottom(x).ticks(5).tickFormat((d) => `${(+d * 100).toFixed(0)}%`))
      .call((sel) => sel.selectAll("path,line").attr("stroke", axisStroke))
      .call((sel) => sel.selectAll("text").attr("fill", "#4d545e").style("font", "10px JetBrains Mono"));

    g.append("g")
      .call(d3.axisLeft(y).ticks(5).tickFormat((d) => `${(+d * 100).toFixed(0)}%`))
      .call((sel) => sel.selectAll("path,line").attr("stroke", axisStroke))
      .call((sel) => sel.selectAll("text").attr("fill", "#4d545e").style("font", "10px JetBrains Mono"));

    // Grid
    g.append("g")
      .selectAll("line.grid-x")
      .data(d3.range(0, 1.01, 0.2))
      .enter()
      .append("line")
      .attr("x1", (d) => x(d))
      .attr("x2", (d) => x(d))
      .attr("y1", 0)
      .attr("y2", h)
      .attr("stroke", "#eef0f3")
      .attr("stroke-dasharray", "2 3");

    // Diagonal
    g.append("line")
      .attr("x1", x(0))
      .attr("y1", y(0))
      .attr("x2", x(1))
      .attr("y2", y(1))
      .attr("stroke", "#4d545e")
      .attr("stroke-dasharray", "4 4")
      .attr("stroke-width", 1);

    // Connecting line for observed points
    const valid = bins.filter((b) => b.observed != null);
    const line = d3
      .line<{ mid: number; observed: number | null }>()
      .x((d) => x(d.mid))
      .y((d) => y(d.observed!));
    g.append("path")
      .datum(valid)
      .attr("fill", "none")
      .attr("stroke", "#11457e")
      .attr("stroke-width", 1.5)
      .attr("d", line as never);

    // Points sized by n
    g.selectAll("circle.bin")
      .data(bins.filter((b) => b.observed != null))
      .enter()
      .append("circle")
      .attr("cx", (d) => x(d.mid))
      .attr("cy", (d) => y(d.observed!))
      .attr("r", (d) => 4 + Math.min(10, d.n))
      .attr("fill", "#11457e")
      .attr("fill-opacity", 0.35)
      .attr("stroke", "#11457e");

    // Axis labels
    g.append("text")
      .attr("x", w / 2)
      .attr("y", h + 32)
      .attr("text-anchor", "middle")
      .attr("fill", "#4d545e")
      .style("font", "10px JetBrains Mono")
      .style("letter-spacing", "0.18em")
      .style("text-transform", "uppercase")
      .text(t("foresight.x.confidence"));

    g.append("text")
      .attr("transform", `rotate(-90)`)
      .attr("x", -h / 2)
      .attr("y", -34)
      .attr("text-anchor", "middle")
      .attr("fill", "#4d545e")
      .style("font", "10px JetBrains Mono")
      .style("letter-spacing", "0.18em")
      .style("text-transform", "uppercase")
      .text(t("foresight.y.observed"));
  }, [bins, t]);

  return (
    <svg ref={ref} width="100%" preserveAspectRatio="xMidYMid meet" className="block max-w-full" />
  );
}

function BarChart({
  data,
  xLabel,
  yLabel,
}: {
  data: { label: string; n: number; rate: number }[];
  xLabel: string;
  yLabel: string;
}) {
  const ref = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    if (!ref.current) return;
    const svg = d3.select(ref.current);
    svg.selectAll("*").remove();

    const W = 480;
    const H = 280;
    const M = { top: 14, right: 14, bottom: 38, left: 42 };
    const w = W - M.left - M.right;
    const h = H - M.top - M.bottom;

    const x = d3.scaleBand<string>().domain(data.map((d) => d.label)).range([0, w]).padding(0.3);
    const y = d3.scaleLinear().domain([0, 1]).range([h, 0]);

    const g = svg.attr("viewBox", `0 0 ${W} ${H}`).append("g").attr("transform", `translate(${M.left},${M.top})`);

    g.append("g")
      .attr("transform", `translate(0,${h})`)
      .call(d3.axisBottom(x))
      .call((sel) => sel.selectAll("path,line").attr("stroke", "#d6dae0"))
      .call((sel) => sel.selectAll("text").attr("fill", "#4d545e").style("font", "10px JetBrains Mono"));

    g.append("g")
      .call(d3.axisLeft(y).ticks(4).tickFormat((d) => `${(+d * 100).toFixed(0)}%`))
      .call((sel) => sel.selectAll("path,line").attr("stroke", "#d6dae0"))
      .call((sel) => sel.selectAll("text").attr("fill", "#4d545e").style("font", "10px JetBrains Mono"));

    g.selectAll("rect.bar")
      .data(data)
      .enter()
      .append("rect")
      .attr("x", (d) => x(d.label) ?? 0)
      .attr("y", (d) => (d.n === 0 ? h : y(d.rate)))
      .attr("width", x.bandwidth())
      .attr("height", (d) => (d.n === 0 ? 0 : h - y(d.rate)))
      .attr("fill", "#11457e")
      .attr("fill-opacity", 0.65);

    g.selectAll("text.n")
      .data(data)
      .enter()
      .append("text")
      .attr("x", (d) => (x(d.label) ?? 0) + x.bandwidth() / 2)
      .attr("y", (d) => (d.n === 0 ? h - 4 : y(d.rate) - 6))
      .attr("text-anchor", "middle")
      .attr("fill", "#12151a")
      .style("font", "10px JetBrains Mono")
      .text((d) => `n=${d.n}`);

    g.append("text")
      .attr("x", w / 2)
      .attr("y", h + 32)
      .attr("text-anchor", "middle")
      .attr("fill", "#4d545e")
      .style("font", "10px JetBrains Mono")
      .style("letter-spacing", "0.18em")
      .style("text-transform", "uppercase")
      .text(xLabel);

    g.append("text")
      .attr("transform", `rotate(-90)`)
      .attr("x", -h / 2)
      .attr("y", -32)
      .attr("text-anchor", "middle")
      .attr("fill", "#4d545e")
      .style("font", "10px JetBrains Mono")
      .style("letter-spacing", "0.18em")
      .style("text-transform", "uppercase")
      .text(yLabel);
  }, [data, xLabel, yLabel]);

  return (
    <svg ref={ref} width="100%" preserveAspectRatio="xMidYMid meet" className="block max-w-full" />
  );
}

function ForecastsTable({
  forecasts,
  lang,
  t,
}: {
  forecasts: Forecast[];
  lang: "es" | "en" | "pt";
  t: (k: string) => string;
}) {
  // Sort: open first, then most recent made_on
  const sorted = [...forecasts].sort((a, b) => {
    if (a.state === "open" && b.state !== "open") return -1;
    if (b.state === "open" && a.state !== "open") return 1;
    return b.made_on.localeCompare(a.made_on);
  });

  const stateBadge = (s: Forecast["state"]) => {
    if (s === "open")
      return (
        <span className="px-2 py-0.5 border border-[var(--hairline)] text-[var(--ink-2)] font-mono text-[10px] uppercase tracking-[0.16em]">
          {t("foresight.state.open")}
        </span>
      );
    if (s === "resolved-correct")
      return (
        <span className="px-2 py-0.5 border border-[var(--accent)] text-[var(--accent)] font-mono text-[10px] uppercase tracking-[0.16em]">
          {t("foresight.state.correct")}
        </span>
      );
    return (
      <span className="px-2 py-0.5 border border-[var(--bad)]/60 text-[var(--bad)] font-mono text-[10px] uppercase tracking-[0.16em]">
        {t("foresight.state.wrong")}
      </span>
    );
  };

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="border-b border-[var(--hairline)]">
          <tr className="text-[var(--ink-3)]">
            <th className="text-left py-2 pr-3 font-mono text-[10px] tracking-[0.16em] uppercase">
              {t("foresight.col.prediction")}
            </th>
            <th className="text-left py-2 pr-3 font-mono text-[10px] tracking-[0.16em] uppercase">
              {t("foresight.col.made")}
            </th>
            <th className="text-left py-2 pr-3 font-mono text-[10px] tracking-[0.16em] uppercase">
              {t("foresight.col.resolves")}
            </th>
            <th className="text-left py-2 pr-3 font-mono text-[10px] tracking-[0.16em] uppercase">
              {t("foresight.col.confidence")}
            </th>
            <th className="text-left py-2 pr-3 font-mono text-[10px] tracking-[0.16em] uppercase">
              {t("foresight.col.state")}
            </th>
            <th className="text-left py-2 pr-3 font-mono text-[10px] tracking-[0.16em] uppercase">
              {t("foresight.col.evidence")}
            </th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((f) => {
            const text = lang === "en" ? f.prediction_en : lang === "pt" ? f.prediction_pt : f.prediction_es;
            return (
              <tr key={f.id} className="border-b border-[var(--hairline)]/50 align-top">
                <td className="py-3 pr-3 max-w-md">
                  {text}
                  {f.illustrative && (
                    <span className="ml-2 px-1.5 py-0.5 border border-[var(--warn)]/50 text-[var(--warn)] font-mono text-[9px] uppercase tracking-[0.14em] whitespace-nowrap">
                      {t("foresight.badge.seed")}
                    </span>
                  )}
                </td>
                <td className="py-3 pr-3 text-[var(--ink-3)] font-mono text-xs">{f.made_on}</td>
                <td className="py-3 pr-3 text-[var(--ink-3)] font-mono text-xs">{f.resolves_on}</td>
                <td className="py-3 pr-3 font-mono text-xs">{(f.confidence * 100).toFixed(0)}%</td>
                <td className="py-3 pr-3">{stateBadge(f.state)}</td>
                <td className="py-3 pr-3">
                  {f.evidence_url && !/example\./.test(f.evidence_url) ? (
                    <a
                      href={f.evidence_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[var(--accent)] hover:underline font-mono text-xs"
                    >
                      {t("routes-foresight.evidence_link")}
                    </a>
                  ) : (
                    <span className="text-[var(--ink-3)] font-mono text-xs">
                      {t("routes-foresight.evidence_none")}
                    </span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
