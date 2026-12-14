import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useLang, useT } from "@/i18n/I18nProvider";
import { TopNav } from "@/components/TopNav";
import { COUNTRIES } from "@/data/geographies";
import { getCompositeSeries } from "@/lib/scores-data";
import { countryName } from "@/lib/localize-geo";

/**
 * /horizonte-2035 — backcasting / "are we on track for 2035?" foresight module.
 *
 * Futuros targets tangible 2035 outcomes but has no futures layer. This page
 * applies the UK Futures Toolkit's backcasting primitive: it extends each
 * country's *historical composite slope* (least-squares over the last 10 years
 * of the cited index) to 2035 and compares the projection to a user-set target.
 *
 * This is explicitly a TREND EXTRAPOLATION, not a forecast — the assumption
 * (linear continuation of the historical slope) is stated on the page, and the
 * real 2010–2024 series is shown so the projection is grounded, per house rule
 * "if projecting, show base rate + assumption." Purely additive: client-side
 * over the in-memory scores.json cache, no data files, no API.
 */

type Lang = "es" | "en" | "pt";
const TARGET_YEAR = 2035;

/** Ordinary least-squares slope of score on year for the last `n` points. */
function recentSlope(series: { year: number; score: number }[], n = 10): number {
  const pts = series.slice(-n);
  if (pts.length < 2) return 0;
  const k = pts.length;
  const sx = pts.reduce((a, p) => a + p.year, 0);
  const sy = pts.reduce((a, p) => a + p.score, 0);
  const sxx = pts.reduce((a, p) => a + p.year * p.year, 0);
  const sxy = pts.reduce((a, p) => a + p.year * p.score, 0);
  const denom = k * sxx - sx * sx;
  if (denom === 0) return 0;
  return (k * sxy - sx * sy) / denom;
}

interface Row {
  iso3: string;
  now: number;
  nowYear: number;
  slope: number;
  proj: number;
  reqPace: number;
  onTrack: boolean;
}

interface PMarket {
  question: string; tag: string; label: string; prob_pct: number; outcome: string;
  volume_usd: number; end_date: string; url: string;
}
interface PMDoc {
  generated_at: string; source: string; source_url: string; count: number;
  disclaimer_es: string; disclaimer_en: string; markets: PMarket[];
}

// Prediction-market forward signal (Polymarket) — external, transient, NOT part
// of the cited corpus. Rendered as a clearly-labeled companion to the structural
// backcast above: what the crowd is pricing for the region's near-term politics.
function PredictionMarkets({ lang }: { lang: Lang }) {
  const t = useT();
  const [doc, setDoc] = useState<PMDoc | null>(null);
  const [err, setErr] = useState(false);
  useEffect(() => {
    void fetch("/data/polymarket/latam-markets.json")
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then(setDoc)
      .catch(() => setErr(true));
  }, []);
  if (err || (doc && !doc.markets.length)) return null;
  const asOf = doc?.generated_at?.slice(0, 10) ?? "";
  const tagName = (tag: string) =>
    tag === "LATAM" ? t("routes-horizonte-2035.region") : countryName(tag, lang);
  return (
    <section className="mt-12 border-t border-[var(--hairline)] pt-6">
      <div className="flex items-baseline justify-between flex-wrap gap-2 mb-1">
        <h2 className="text-[15px] font-medium text-[var(--ink)]">
          {t("routes-horizonte-2035.prediction_markets_heading")}
        </h2>
        {asOf && <span className="font-mono text-[10px] text-[var(--ink-3)]">Polymarket · {asOf}</span>}
      </div>
      <p className="text-[11px] text-[var(--ink-3)] leading-relaxed max-w-3xl mb-4">
        {doc ? (lang === "en" ? doc.disclaimer_en : doc.disclaimer_es) : ""}
      </p>
      <ul className="grid gap-x-8 gap-y-2.5 sm:grid-cols-2">
        {doc?.markets.map((m, i) => (
          <li key={i} className="grid grid-cols-[1fr_3.5rem] items-center gap-3">
            <a
              href={m.url}
              target="_blank"
              rel="noopener noreferrer"
              className="min-w-0 group"
              title={`$${(m.volume_usd / 1e6).toFixed(1)}M · ${m.outcome}`}
            >
              <span className="block text-[12.5px] text-[var(--ink-2)] group-hover:text-[var(--ink)] leading-snug truncate">
                <span className="font-mono text-[10px] text-[var(--ink-3)]">{tagName(m.tag)} · </span>
                {m.label ? `${m.label}: ` : ""}{m.question}
              </span>
              <span className="relative block h-1 mt-1 rounded-full bg-[var(--hairline)] overflow-hidden">
                <span className="absolute inset-y-0 left-0 rounded-full bg-[var(--accent)]" style={{ width: `${m.prob_pct}%` }} />
              </span>
            </a>
            <span className="font-mono text-[13px] tabular-nums text-right text-[var(--accent)]">
              {m.prob_pct.toFixed(0)}%
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function Horizonte2035Page() {
  const { lang } = useLang() as { lang: Lang };
  const t = useT();
  const [target, setTarget] = useState(75);

  const rows = useMemo<Row[]>(() => {
    return COUNTRIES.map((g) => {
      const series = getCompositeSeries(g.iso3);
      if (!series.length) return null;
      const last = series[series.length - 1];
      const slope = recentSlope(series, 10);
      const yrs = TARGET_YEAR - last.year;
      const proj = Math.max(0, Math.min(100, last.score + slope * yrs));
      const reqPace = yrs > 0 ? (target - last.score) / yrs : 0;
      return {
        iso3: g.iso3,
        now: last.score,
        nowYear: last.year,
        slope,
        proj,
        reqPace,
        onTrack: proj >= target,
      };
    })
      .filter((r): r is Row => r !== null)
      .sort((a, b) => b.proj - a.proj);
  }, [target]);

  const onTrackN = rows.filter((r) => r.onTrack).length;

  // Base year and series origin derived from the composite data (scores.json),
  // never hardcoded — so the legend, markers and method footnote stay truthful
  // after the next score-year bump. nowYear = latest year present; startYear =
  // earliest year of the grounded goalpost series shown on the page.
  const { startYear, nowYear } = useMemo(() => {
    let minY = Infinity;
    let maxY = 0;
    for (const g of COUNTRIES) {
      const s = getCompositeSeries(g.iso3);
      if (!s.length) continue;
      if (s[0].year < minY) minY = s[0].year;
      if (s[s.length - 1].year > maxY) maxY = s[s.length - 1].year;
    }
    return { startYear: Number.isFinite(minY) ? minY : 2010, nowYear: maxY || TARGET_YEAR };
  }, [rows.length]);

  return (
    <div className="flex flex-col flex-1 min-h-0">
      <TopNav crumb={t("routes-horizonte-2035.crumb")} />
      <main className="max-w-[1100px] mx-auto px-6 py-10 pb-24 w-full">
        <header className="max-w-3xl">
          <h1 className="text-3xl md:text-4xl font-medium tracking-tight mb-4">{t("routes-horizonte-2035.title")}</h1>
          <p className="text-[15px] text-[var(--ink-2)] leading-relaxed">{t("routes-horizonte-2035.lede")}</p>
        </header>

        {/* Target control + summary */}
        <section className="mt-8 flex flex-wrap items-center gap-x-8 gap-y-4">
          <div className="flex items-center gap-3">
            <label htmlFor="target" className="kicker text-[var(--ink-3)]">
              {t("routes-horizonte-2035.target")}
            </label>
            <input
              id="target"
              type="range"
              min={40}
              max={95}
              step={1}
              value={target}
              onChange={(e) => setTarget(Number(e.target.value))}
              className="accent-[var(--accent)] cursor-pointer w-44"
            />
            <span className="font-mono text-[15px] text-[var(--accent)] tabular-nums w-8">{target}</span>
          </div>
          <div className="text-[13px] text-[var(--ink-2)]">
            <span className="font-mono text-[var(--accent)] text-[17px]">{onTrackN}</span>
            <span className="text-[var(--ink-3)]"> / {rows.length} </span>
            {t("routes-horizonte-2035.on_track_count")}
          </div>
        </section>

        {/* Legend */}
        <div className="flex flex-wrap gap-x-5 gap-y-1.5 mt-6 text-[11px] text-[var(--ink-3)]">
          <span className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-[var(--ink-2)]" /> {t("routes-horizonte-2035.legend_now", { year: nowYear })}
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-[var(--accent)]" /> {t("routes-horizonte-2035.legend_proj")}
          </span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block w-0.5 h-3 bg-[var(--ink)]" /> {t("routes-horizonte-2035.legend_target")}
          </span>
        </div>

        {/* Rows */}
        <ol className="mt-3">
          {rows.map((r) => {
            const paceOk = r.slope >= r.reqPace;
            return (
              <li
                key={r.iso3}
                className="grid grid-cols-[8.5rem_1fr_5.5rem] sm:grid-cols-[10rem_1fr_4rem_5.5rem] items-center gap-3 py-2.5 border-b border-[var(--hairline)]"
              >
                <span className="text-[14px] text-[var(--ink)] truncate">{countryName(r.iso3, lang)}</span>

                {/* Track: 0..100 with now, projection, target markers */}
                <div className="relative h-5">
                  <span className="absolute top-1/2 -translate-y-1/2 left-0 right-0 h-px bg-[var(--hairline)]" />
                  {/* now → projection segment */}
                  <span
                    className="absolute top-1/2 -translate-y-1/2 h-0.5 bg-[var(--accent)]/40"
                    style={{
                      left: `${Math.min(r.now, r.proj)}%`,
                      width: `${Math.abs(r.proj - r.now)}%`,
                    }}
                  />
                  {/* target marker */}
                  <span
                    className="absolute top-0 bottom-0 w-0.5 bg-[var(--ink)]"
                    style={{ left: `${target}%` }}
                    aria-hidden
                  />
                  {/* now marker */}
                  <span
                    className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2 h-2 rounded-full bg-[var(--ink-2)]"
                    style={{ left: `${r.now}%` }}
                    title={`${t("routes-horizonte-2035.now", { year: r.nowYear })}: ${Math.round(r.now)}`}
                  />
                  {/* projection marker */}
                  <span
                    className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2.5 h-2.5 rounded-full bg-[var(--accent)]"
                    style={{ left: `${r.proj}%` }}
                    title={`${t("routes-horizonte-2035.proj")}: ${Math.round(r.proj)}`}
                  />
                </div>

                {/* projection number (hidden on xs to fit) */}
                <span className="hidden sm:block font-mono text-[13px] text-[var(--ink)] tabular-nums text-right">
                  {Math.round(r.proj)}
                </span>

                {/* status / required pace */}
                <span className="text-right">
                  <span
                    className="font-mono text-[10px] tracking-[0.08em] uppercase"
                    style={{ color: r.onTrack ? "var(--accent)" : "#b3251f" }}
                  >
                    {r.onTrack ? t("routes-horizonte-2035.on_track") : t("routes-horizonte-2035.off_track")}
                  </span>
                  <span
                    className="block font-mono text-[11px] tabular-nums"
                    style={{ color: paceOk ? "var(--accent)" : "var(--ink-3)" }}
                    title={t("routes-horizonte-2035.pace_help", { year: nowYear })}
                  >
                    {r.reqPace > 0
                      ? `+${r.reqPace.toFixed(1)}${t("routes-horizonte-2035.per_year_suffix")}`
                      : `${r.reqPace.toFixed(1)}${t("routes-horizonte-2035.per_year_suffix")}`}
                  </span>
                </span>
              </li>
            );
          })}
        </ol>

        <p className="text-[11px] text-[var(--ink-3)] mt-3">{t("routes-horizonte-2035.pace_help", { year: nowYear })}</p>

        {/* Prediction-market forward signal (external, transient) */}
        <PredictionMarkets lang={lang} />

        {/* Method */}
        <footer className="mt-12 border-t border-[var(--hairline)] pt-6 max-w-3xl">
          <p className="text-[11px] text-[var(--ink-3)] leading-relaxed">{t("routes-horizonte-2035.method", { year: nowYear, startYear })}</p>
          <div className="flex flex-wrap gap-x-6 gap-y-2 mt-3">
            <Link
              to="/convergencia"
              className="font-mono text-[10px] tracking-[0.12em] uppercase text-[var(--accent)] hover:text-[var(--ink)] transition-colors"
            >
              {t("routes-horizonte-2035.see_convergencia")} →
            </Link>
            <Link
              to="/metodologia"
              className="font-mono text-[10px] tracking-[0.12em] uppercase text-[var(--ink-3)] hover:text-[var(--ink)] transition-colors"
            >
              {t("routes-horizonte-2035.see_method")} →
            </Link>
          </div>
        </footer>
      </main>
    </div>
  );
}
