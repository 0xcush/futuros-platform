import { useEffect, useMemo, useState } from "react";
import type { Parameter } from "@/data/parameters";
import { PARAMETERS } from "@/data/parameters";
import { compositeSeries, latestScore } from "@/lib/parameter-scores";
import { fetchParameter, fetchNews, fetchSignals } from "@/lib/api";
import type { Indicator, NewsItem, Signal } from "@/types/parameter";
import { fmtDelta, fmtNumber } from "@/lib/format";
import { useLang, useT, type Lang } from "@/i18n/I18nProvider";
import { paramName, paramShort, pickSuffixed } from "@/lib/localize-geo";
import { useMetricL10n } from "@/lib/metric-l10n";
import { isStale, vintageOf } from "@/lib/vintage";
import { useAtlasStore } from "@/store/atlasStore";
import { Sparkline } from "./charts/Sparkline";
import { SourceLanguageNotice } from "./SourceLanguageNotice";
import { Traced } from "./Traced";
import { PeerDeltaChip } from "./blocks/IndicatorsBlock";
import { PillarExtras } from "./blocks/PillarExtras";

/**
 * CountryPanorama — the consolidated 10-pillar core of the country overview.
 *
 * Replaces the flat `CountryIndicatorRowList` + separate tendencias block: each
 * pillar is now an expandable card that folds ALL of that pillar's data inline —
 * composite trend, top indicators (with citations), extracted signals, recent
 * news, and pillar-specific extras (compute/frontier under Innovación;
 * elections/transparency/constitutional/AI-gov under Gobernanza). The full
 * 10-block `ParameterPage` deep view stays one click away via a prominent
 * "ver análisis completo" CTA placed above the key-indicators grid.
 *
 * Density: all pillars start collapsed so the pane reads calm and scannable;
 * the reader expands what they care about. Detail data is fetched lazily, only
 * once a card is open.
 */
export function CountryPanorama({ iso }: { iso: string }) {
  const { lang } = useLang();

  // Per-pillar headline scoring (cheap, from baked composite series).
  const rows = useMemo(() => {
    return PARAMETERS.map((p) => {
      const series = compositeSeries(iso, p.slug);
      const score = latestScore(iso, p.slug);
      const delta5y =
        series.length >= 6 ? series[series.length - 1].score - series[series.length - 6].score : 0;
      return { param: p, series, score, delta5y };
    });
  }, [iso]);

  return (
    <ul className="border-y border-[var(--hairline)] divide-y divide-[var(--hairline)]">
      {rows.map((r) => (
        // Key by iso+slug so switching country remounts each card — resets the
        // open/loaded state cleanly.
        <PillarCard
          key={`${iso}:${r.param.slug}`}
          iso={iso}
          param={r.param}
          series={r.series}
          score={r.score}
          delta5y={r.delta5y}
          lang={lang}
        />
      ))}
    </ul>
  );
}

interface PillarCardProps {
  iso: string;
  param: Parameter;
  series: { year: number; score: number }[];
  score: number;
  delta5y: number;
  lang: Lang;
}

function PillarCard({ iso, param, series, score, delta5y, lang }: PillarCardProps) {
  const [open, setOpen] = useState(false);
  const t = useT();
  const toggleParameter = useAtlasStore((s) => s.toggleParameter);
  const detail = usePillarDetail(iso, param.slug, open);

  const sparkData = useMemo(() => series.map((s) => ({ year: s.year, value: s.score })), [series]);
  const deltaColor = delta5y > 1 ? "var(--good)" : delta5y < -1 ? "var(--bad)" : "var(--ink-3)";
  const name = paramName(param.slug, lang);

  return (
    <li className={open ? "bg-[var(--paper-2)]" : ""}>
      {/* ── Header row (always visible) ─────────────────────────────────── */}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="tap-bounce w-full text-left grid grid-cols-[24px_minmax(0,9.5rem)_minmax(0,1fr)_4.5rem_18px] sm:grid-cols-[24px_minmax(0,11rem)_minmax(0,1fr)_5rem_auto_18px] gap-2.5 sm:gap-3 items-center px-2 py-2.5 hover:bg-[var(--paper-2)] transition-colors"
      >
        <span className="font-mono text-[15px] text-[var(--accent)] leading-none text-center">{param.icon}</span>
        <div className="min-w-0">
          <div className="text-[13px] text-[var(--ink)] truncate leading-tight">{name}</div>
          <div className="kicker text-[var(--ink-3)] truncate mt-0.5">
            {paramShort(param.slug, lang)}
          </div>
        </div>
        <div className="h-8 min-w-0 flex items-center justify-center">
          <Sparkline data={sparkData} width={160} height={32} color="var(--accent)" />
        </div>
        <div className="text-right">
          <div className="font-mono text-[22px] sm:text-[24px] tabular-nums leading-none text-[var(--ink)] tracking-tight">{score}</div>
          <div className="font-mono text-[10px] tabular-nums mt-1 leading-none" style={{ color: deltaColor }}>
            {delta5y >= 0 ? "▲" : "▼"}
            {Math.abs(delta5y)}
          </div>
        </div>
        <span className="hidden sm:block">
          <PeerDeltaChip iso={iso} parameterSlug={param.slug} />
        </span>
        <span
          className="font-mono text-[12px] text-[var(--ink-3)] transition-transform"
          style={{ transform: open ? "rotate(90deg)" : "none" }}
        >
          ›
        </span>
      </button>

      {/* ── Expanded detail (lazy) ──────────────────────────────────────── */}
      {open && (
        <div className="px-2 pb-4 pt-1 space-y-4">
          {/* Pillar-specific extras — own independent lazy lifecycle, mounts
              once and does not thrash when the generic detail load resolves. */}
          <PillarExtras iso={iso} slug={param.slug} lang={lang} />

          {/* Full-pillar CTA — shown as soon as the card opens, above the
              key-indicators grid, so the deep view is the obvious next step. */}
          <button
            type="button"
            onClick={() => toggleParameter(param.slug)}
            className="inline-flex items-center justify-center px-4 py-3 text-[14px] font-medium font-mono rounded-[2px] border-2 border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-2)] hover:bg-[var(--accent)] hover:text-[var(--paper)] transition-colors"
          >
            {t("components-CountryPanorama.open_full_analysis")}
          </button>

          {detail.loading && !detail.data ? (
            <div className="kicker text-[var(--ink-3)] py-2">
              {t("components-CountryPanorama.loading_pillar", { name })}
            </div>
          ) : (
            <>
              {/* Top indicators */}
              {detail.data && detail.data.indicators.length > 0 && (
                <div>
                  <div className="kicker text-[var(--ink-3)] mb-2">
                    {t("components-CountryPanorama.indicators_title")}
                  </div>
                  <ul className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {detail.data.indicators.slice(0, 6).map((ind) => (
                      <MiniIndicator key={ind.id} ind={ind} />
                    ))}
                  </ul>
                </div>
              )}

              {/* Extracted signals — empty is a fact (e.g. salud/BRA), not silence. */}
              {detail.data && (
                <div>
                  <div className="kicker text-[var(--ink-3)] mb-2">
                    {t("components-CountryPanorama.signals_title")}
                  </div>
                  {detail.data.signals.length > 0 ? (
                    <ul className="space-y-1.5">
                      {detail.data.signals.slice(0, 3).map((s) => (
                        <SignalRow key={s.id} signal={s} lang={lang} />
                      ))}
                    </ul>
                  ) : (
                    <p className="text-[12px] text-[var(--ink-3)] leading-snug m-0">
                      {t("components-CountryPanorama.signals_empty")}
                    </p>
                  )}
                </div>
              )}

              {/* Recent news — headlines stay in the source language (the corpus
                  is ~85% Spanish). /personas has always declared that choice;
                  the country profile did not, so an English reader could not
                  tell an untranslated corpus from a broken translation. */}
              {detail.data && detail.data.news.length > 0 && (
                <div>
                  <div className="kicker text-[var(--ink-3)] mb-2">
                    {t("components-CountryPanorama.news_title")}
                  </div>
                  <SourceLanguageNotice
                    noticeKey="components-CountryPanorama.news_source_lang_notice"
                    when={detail.data.news.slice(0, 3).some((n) => n.lang !== lang)}
                    className="mb-2 px-2.5 py-1.5 text-[11px]"
                  />

                  <ul className="space-y-1.5">
                    {detail.data.news.slice(0, 3).map((n) => (
                      <NewsRow key={n.id} item={n} />
                    ))}
                  </ul>
                </div>
              )}

            </>
          )}
        </div>
      )}
    </li>
  );
}

/* ── Lazy per-pillar detail loader ──────────────────────────────────────── */

interface PillarDetail {
  indicators: Indicator[];
  news: NewsItem[];
  signals: Signal[];
}

function usePillarDetail(iso: string, slug: string, enabled: boolean) {
  const [data, setData] = useState<PillarDetail | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!enabled || data) return;
    let cancelled = false;
    setLoading(true);
    Promise.all([fetchParameter(slug, iso), fetchNews(slug, iso), fetchSignals(slug, iso)])
      .then(([p, news, signals]) => {
        if (cancelled) return;
        // Newest first: baked files are not guaranteed date-sorted, and several mix
        // year-only archival reports ("2018") with dated 2026 press items. Without
        // this sort the top-3 "novedades" can lead with decade-old PDFs.
        const sortedNews = [...(news ?? [])].sort((a, b) => {
          const ta = a.date ? Date.parse(a.date) : NaN;
          const tb = b.date ? Date.parse(b.date) : NaN;
          return (Number.isFinite(tb) ? tb : -Infinity) - (Number.isFinite(ta) ? ta : -Infinity);
        });
        setData({ indicators: p.payload.indicators ?? [], news: sortedNews, signals: signals ?? [] });
        setLoading(false);
      })
      .catch(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [iso, slug, enabled, data]);

  return { data, loading };
}

/* ── Compact renderers ──────────────────────────────────────────────────── */

function MiniIndicator({ ind }: { ind: Indicator }) {
  // Parameter-cache payloads carry canonical ES label/unit only; the baked
  // metrics registry supplies label_en/label_pt + unit_en/unit_pt for 549/549
  // metrics (7,076 of 7,178 cache indicator instances). Resolve exactly as
  // IndicatorsBlock does, with ES fallback when a metric is unregistered.
  const { lang } = useLang();
  const l10n = useMetricL10n();
  const { label, unit } = l10n(ind.id, ind.label, ind.unit);
  // As-of year of the figure — printed on the tile so a 2006 Gini is never read
  // as current. The threshold is the platform-wide rule (STALE_AFTER_YEARS = 2),
  // not this tile's old local 3-year one: two surfaces disagreeing about what
  // "stale" means is how the atlas came to publish a 2020 figure unflagged.
  const lastYear = vintageOf(ind) ?? undefined;
  const stale = lastYear !== undefined && isStale(lastYear);
  const direction =
    ind.delta_pct == null
      ? "neutral"
      : (ind.good_direction === "up" && ind.delta_pct > 0) ||
          (ind.good_direction === "down" && ind.delta_pct < 0)
        ? "good"
        : ind.good_direction === "neutral"
          ? "neutral"
          : "bad";
  const deltaColor =
    direction === "good" ? "var(--color-good)" : direction === "bad" ? "var(--bad)" : "var(--ink-3)";
  return (
    <li className="border border-[var(--hairline)] bg-[var(--paper)] p-2">
      <div className="text-[10px] text-[var(--ink-2)] leading-tight line-clamp-2 min-h-[2.2em]">{label}</div>
      <div className="flex items-baseline justify-between gap-1 mt-1">
        <span className="font-mono text-[14px] text-[var(--ink)] tabular-nums">
          <Traced cite={ind.citation_id} display={fmtNumber(ind.value, undefined, lang)} unit={unit} label={label} />
        </span>
        <span className="text-[9px] text-[var(--ink-3)] font-mono uppercase whitespace-nowrap">
          {unit}
          {lastYear !== undefined && (
            <span style={stale ? { color: "var(--amber)" } : undefined}>
              {unit ? " · " : ""}
              {lastYear}
            </span>
          )}
        </span>
      </div>
      <div className="mt-1">
        <Sparkline data={ind.series} width={110} height={20} strokeWidth={1.2} />
      </div>
      <div className="flex items-center justify-between mt-1 text-[10px]">
        <span className="font-mono tabular-nums" style={{ color: deltaColor }}>
          {fmtDelta(ind.delta_pct)}
        </span>
      </div>
    </li>
  );
}

function SignalRow({ signal, lang }: { signal: Signal; lang: Lang }) {
  const t = useT();
  // Three-way: signals carry claim_es/claim_en/claim_pt (1018/1018 populated).
  // The former `lang === "en" ? … : claim_es` left PT structurally unreachable.
  const claim = pickSuffixed(signal, "claim", lang) || signal.claim_es;
  return (
    <li className="text-[12px] text-[var(--ink-2)] leading-snug flex gap-2">
      <span className="text-[var(--ink-3)] shrink-0 mt-[3px]">•</span>
      <span className="min-w-0">
        {/* `figure` is the Spanish-formatted verbatim quote the check-signals
            gate matched against the source document ("4.154"), so it is only
            correct in ES — and the localized claim already restates the number
            in the reader's own format ("4,154 intentional homicides"). Showing
            both produced "4.154Ecuador recorded 4,154…". */}
        {lang === "es" && signal.figure && (
          <>
            <span className="font-mono text-[var(--ink)] tabular-nums">{signal.figure}</span>
            <span className="text-[var(--ink-3)] mx-1" aria-hidden>
              ·
            </span>
          </>
        )}
        {claim}
        {signal.source_url ? (
          <a
            href={signal.source_url}
            target="_blank"
            rel="noreferrer"
            className="text-[var(--cite)] hover:underline ml-1 whitespace-nowrap"
          >
            {signal.source_name || t("components-CountryPanorama.source_fallback")} ↗
          </a>
        ) : signal.source_name ? (
          <span className="kicker text-[var(--ink-3)] ml-1">· {signal.source_name}</span>
        ) : null}
      </span>
    </li>
  );
}

function NewsRow({ item }: { item: NewsItem }) {
  return (
    <li className="text-[12px] leading-snug">
      <a
        href={item.url}
        target="_blank"
        rel="noreferrer"
        className="text-[var(--ink)] hover:text-[var(--accent)] hover:underline"
      >
        {item.title}
      </a>
      <span className="kicker text-[var(--ink-3)] ml-1.5 whitespace-nowrap">
        {item.source}
        {item.date ? ` · ${item.date.slice(0, 10)}` : ""}
      </span>
    </li>
  );
}
