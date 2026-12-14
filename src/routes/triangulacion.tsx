import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useT } from "@/i18n/I18nProvider";

/**
 * /triangulacion — cross-source validation.
 *
 * Surfaces scripts/bake-triangulation.ts: every metric measured by >=2
 * independent sources for the same country, with the spread between them. The
 * point is integrity — a serious platform shows where sources agree (which
 * boosts confidence) AND where they disagree (which flags a vintage/method
 * difference to investigate), rather than silently picking one number.
 *
 * Data-forward, ES-primary, cited inline. Reads only already-cited indicators
 * (no new sources), so this surface stays collision-free.
 */

interface TSource {
  source: string; value: number; unit: string; citation_id: string;
  vintage_year: number | null; latest_value?: number; latest_year?: number | null;
}
interface TRecord {
  geography_iso: string; country_name: string; parameter: string; metric_label: string;
  n_sources: number;
  /** Year every value in `sources` is read at; null ⇒ no shared year exists. */
  comparison_year: number | null;
  /** Same-year spread — the disagreement measure. null when unaligned. */
  spread_pct: number | null;
  /** Spread between each source's own latest value, whatever its year. */
  latest_spread_pct: number | null;
  vintage_span_years: number;
  /** Latest values look >10% apart but the same-year values agree. */
  vintage_gap: boolean;
  classification: string; mean: number;
  unit_mismatch: boolean; sources: TSource[];
}
interface TIndex {
  generated_at: string; description_es: string;
  counts: {
    total: number; discrepancia: number; menor: number; concuerdan: number;
    brecha_vintage?: number; vintage_gap_flagged?: number; excluded_scale: number;
  };
  records: TRecord[];
}

const CLASS_META: Record<string, { color: string }> = {
  "discrepancia": { color: "var(--bad)" },
  "discrepancia-menor": { color: "var(--warn)" },
  "concuerdan": { color: "var(--good)" },
  // No year in common: not a disagreement, an elapsed-time gap.
  "brecha-de-vintage": { color: "var(--ink-3)" },
};

type Filter = "todas" | "discrepancia" | "vintage" | "concuerdan";

export function TriangulacionPage() {
  const t = useT();
  const [data, setData] = useState<TIndex | null>(null);
  const [filter, setFilter] = useState<Filter>("todas");

  const classLabel = (classification: string): string => {
    if (classification === "discrepancia") return t("routes-triangulacion.class_discrepancia");
    if (classification === "discrepancia-menor") return t("routes-triangulacion.class_discrepancia_menor");
    if (classification === "brecha-de-vintage") return t("routes-triangulacion.class_brecha_vintage");
    return t("routes-triangulacion.class_concuerdan");
  };

  useEffect(() => {
    fetch("/data/triangulation/_index.json")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: TIndex | null) => setData(d))
      .catch(() => setData(null));
  }, []);

  const rows = useMemo(() => {
    const recs = data?.records ?? [];
    // "Divergentes" = same-year disagreement only. A row whose sources agree in
    // the year they share is not divergent, however far apart their latest
    // vintages are; those live in their own filter.
    if (filter === "discrepancia") {
      return recs.filter((r) => r.classification === "discrepancia" || r.classification === "discrepancia-menor");
    }
    if (filter === "vintage") return recs.filter((r) => r.vintage_gap || r.classification === "brecha-de-vintage");
    if (filter === "concuerdan") return recs.filter((r) => r.classification === "concuerdan");
    return recs;
  }, [data, filter]);

  return (
    <main className="min-h-[100svh] bg-bg text-ink px-5 sm:px-6 py-6 sm:py-8 pb-24 md:pb-12">
      <div className="max-w-[1000px] mx-auto">
        <nav className="kicker mb-6 flex items-baseline gap-2">
          <Link to="/metodologia" className="text-ink-mute hover:text-ink">{t("routes-triangulacion.nav_metodologia")}</Link>
          <span className="text-ink-dim">/</span>
          <span className="text-ink">{t("routes-triangulacion.nav_validacion_cruzada")}</span>
        </nav>

        <header className="mb-7">
          <h1 className="text-3xl md:text-4xl font-medium tracking-tight mb-3">
            {t("routes-triangulacion.heading")}
          </h1>
          <p className="text-ink-mute leading-relaxed max-w-3xl">
            {t("routes-triangulacion.intro")}
          </p>
        </header>

        {!data ? (
          <div className="panel-soft p-8 text-center text-ink-mute text-sm">{t("routes-triangulacion.loading")}</div>
        ) : (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 mb-5">
              <Stat n={data.counts.total} label={t("routes-triangulacion.stat_total")} />
              <Stat n={data.counts.concuerdan} label={t("routes-triangulacion.stat_concuerdan")} color="var(--good)" />
              <Stat n={data.counts.menor + data.counts.discrepancia} label={t("routes-triangulacion.stat_divergen")} color="var(--warn)" />
              <Stat n={data.counts.discrepancia} label={t("routes-triangulacion.stat_discrepancia")} color="var(--bad)" />
              <Stat
                n={(data.counts.vintage_gap_flagged ?? 0) + (data.counts.brecha_vintage ?? 0)}
                label={t("routes-triangulacion.stat_vintage_gap")}
                color="var(--ink-2)"
              />
            </div>

            <div className="flex flex-wrap gap-2 mb-4">
              {(["todas", "discrepancia", "vintage", "concuerdan"] as Filter[]).map((f) => (
                <button key={f} type="button" onClick={() => setFilter(f)}
                  className={`text-xs px-3 py-1.5 border rounded-[2px] transition-colors ${
                    filter === f ? "border-accent text-accent bg-accent/10" : "border-line text-ink-mute hover:text-ink hover:border-ink-mute"
                  }`}>
                  {f === "todas"
                    ? t("routes-triangulacion.filter_todas")
                    : f === "discrepancia"
                      ? t("routes-triangulacion.filter_divergentes")
                      : f === "vintage"
                        ? t("routes-triangulacion.filter_vintage")
                        : t("routes-triangulacion.filter_coincidentes")}
                </button>
              ))}
            </div>

            <div className="panel-soft divide-y divide-line-soft">
              {rows.map((r, i) => {
                const cm = CLASS_META[r.classification] ?? CLASS_META["concuerdan"];
                return (
                  <div key={`${r.geography_iso}-${r.metric_label}-${i}`} className="px-4 py-3 grid grid-cols-1 sm:grid-cols-[160px_1fr_auto] gap-x-4 gap-y-1 items-baseline">
                    <div className="min-w-0">
                      <div className="text-[13px] text-ink truncate">{r.metric_label}</div>
                      <div className="text-[10px] text-ink-dim font-mono">{r.country_name}</div>
                    </div>
                    <div className="flex flex-wrap gap-x-3 gap-y-0.5 font-mono text-[11px]">
                      {r.sources.map((s) => (
                        <span key={s.source} className="text-ink-mute whitespace-nowrap">
                          <span className="text-ink-dim">{s.source}</span> {s.value}
                          {s.vintage_year ? <span className="text-ink-dim">·{String(s.vintage_year).slice(2)}</span> : null}
                        </span>
                      ))}
                      {r.unit_mismatch && <span className="text-[9px] text-ink-dim" title={t("routes-triangulacion.unit_mismatch_title")}>{t("routes-triangulacion.unit_mismatch")}</span>}
                      {(r.vintage_gap || r.classification === "brecha-de-vintage") && (
                        <span
                          className="text-[9px] uppercase tracking-wide px-1 py-px border border-line rounded-[2px] text-ink-dim whitespace-nowrap"
                          title={t("routes-triangulacion.vintage_gap_title", {
                            years: r.vintage_span_years,
                            latest: r.latest_spread_pct ?? 0,
                          })}
                        >
                          {t("routes-triangulacion.vintage_gap_chip")}
                        </span>
                      )}
                    </div>
                    <div className="text-right whitespace-nowrap">
                      <span className="font-mono text-[11px] tabular-nums"
                        style={{ color: cm.color }} title={classLabel(r.classification)}>
                        {r.spread_pct != null ? `Δ ${r.spread_pct}%` : t("routes-triangulacion.no_common_year")}
                      </span>
                      {r.comparison_year != null && (
                        <span className="block font-mono text-[9px] text-ink-dim"
                          title={t("routes-triangulacion.comparison_year_title")}>
                          {t("routes-triangulacion.comparison_year", { year: r.comparison_year })}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
              {rows.length === 0 && <div className="px-4 py-8 text-center text-ink-mute text-sm">{t("routes-triangulacion.empty")}</div>}
            </div>

            <p className="text-[10px] text-ink-dim font-mono mt-4 leading-relaxed">
              {t("routes-triangulacion.method_note")} {data.counts.excluded_scale > 0 && t("routes-triangulacion.excluded_scale", { count: data.counts.excluded_scale })}
              {" "}{t("routes-triangulacion.citation_note")}
            </p>
          </>
        )}
      </div>
    </main>
  );
}

function Stat({ n, label, color }: { n: number; label: string; color?: string }) {
  return (
    <div className="panel-soft p-3">
      <div className="text-2xl font-medium tabular-nums" style={color ? { color } : undefined}>{n}</div>
      <div className="text-[10px] text-ink-mute leading-tight mt-0.5">{label}</div>
    </div>
  );
}
