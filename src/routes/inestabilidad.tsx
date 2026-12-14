import { useEffect, useMemo, useState } from "react";
import { TopNav } from "@/components/TopNav";
import { useLang, useT, type Lang } from "@/i18n/I18nProvider";
import { countryName, pickLocalized } from "@/lib/localize-geo";
import { useMetricL10n } from "@/lib/metric-l10n";

// Instability Nowcast — relative event-pressure (0–100) across the 25 countries.
// Data baked by scripts/bake-instability-nowcast.ts. Every underlying number is
// cited; the score is an explicitly RELATIVE, event-pressure measure (recent
// shock load), distinct from structural resilience and the democratic index.

interface IndexEntry {
  iso3: string;
  name_es: string;
  score: number;
  confidence: "high" | "medium" | "low";
  top_driver_es: string;
  rank: number;
}
interface IndexDoc {
  generated_at: string;
  count: number;
  methodology_es: string;
  entries: IndexEntry[];
}
interface SubIndicator {
  id: string;
  label_es: string;
  value: number;
  unit: string;
  pressure: number;
  year: number;
  citation_id: string;
  source: string;
  source_url: string;
}
interface Component {
  key: string;
  label_es: string;
  label_en: string;
  label_pt?: string;
  weight: number;
  score: number;
  indicators: SubIndicator[];
}
interface CountryDoc {
  iso3: string;
  iso2: string;
  name_es: string;
  generated_at: string;
  score: number;
  confidence: "high" | "medium" | "low";
  components: Component[];
  methodology_es: string;
  citations: { id: string; source: string; title: string; url?: string; year?: number }[];
}

// UI language → BCP-47 locale for number/date formatting. Kept explicit because
// the bare "es" that used to be pinned here rendered "45,23" to EN readers, and
// "es-419" is byte-identical to en-US (wrong for pt-BR).
const NUM_LOCALE: Record<Lang, string> = { es: "es", en: "en-US", pt: "pt-BR" };

// Green (low pressure) → amber → red (high pressure).
function pressureColor(score: number): string {
  const t = Math.max(0, Math.min(100, score)) / 100;
  const hue = 140 - 140 * t; // 140=green → 0=red
  return `hsl(${hue}, 68%, 45%)`;
}

function Bar({ score }: { score: number }) {
  return (
    <span className="inline-flex items-center gap-2 w-full">
      <span className="relative h-1.5 flex-1 rounded-full bg-[var(--surface-2,rgba(127,127,127,0.15))] overflow-hidden">
        <span
          className="absolute inset-y-0 left-0 rounded-full"
          style={{ width: `${score}%`, backgroundColor: pressureColor(score) }}
        />
      </span>
      <span className="font-mono text-[11px] tabular-nums w-9 text-right" style={{ color: pressureColor(score) }}>
        {score.toFixed(0)}
      </span>
    </span>
  );
}

export function InstabilityPage() {
  const t = useT();
  const { lang } = useLang();
  // Sub-indicator labels/units ship as canonical ES in the nowcast payload; the
  // metrics registry carries label_en/label_pt + unit_en/unit_pt for all 7 ids.
  const l10n = useMetricL10n();
  const [index, setIndex] = useState<IndexDoc | null>(null);
  const [active, setActive] = useState<CountryDoc | null>(null);
  const [view, setView] = useState<"matrix" | "detail">("matrix");

  useEffect(() => {
    void fetch("/data/instability-nowcast/_index.json")
      .then((r) => r.json())
      .then(setIndex)
      .catch(() => setIndex({ generated_at: "", count: 0, methodology_es: "", entries: [] }));
  }, []);

  function openCountry(iso3: string) {
    void fetch(`/data/instability-nowcast/${iso3}.json`)
      .then((r) => r.json())
      .then((c: CountryDoc) => {
        setActive(c);
        setView("detail");
      });
  }

  const stats = useMemo(() => {
    if (!index?.entries.length) return null;
    const mean = index.entries.reduce((a, e) => a + e.score, 0) / index.entries.length;
    const top = index.entries[0];
    const drivers = new Map<string, number>();
    for (const e of index.entries) drivers.set(e.top_driver_es, (drivers.get(e.top_driver_es) ?? 0) + 1);
    const topDriver = [...drivers.entries()].sort((a, b) => b[1] - a[1])[0];
    return { mean, top, topDriver };
  }, [index]);

  return (
    <div className="min-h-[100svh] flex flex-col bg-[var(--bg)]">
      <TopNav crumb={t("routes-inestabilidad.crumb")} />

      <main className="max-w-[1400px] mx-auto px-6 py-8 pb-24 md:pb-12 w-full">
        <header className="mb-6 max-w-3xl">
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-[var(--accent)] mb-3">
            {index
              ? t("routes-inestabilidad.event_pressure_count", { count: index.count })
              : t("routes-inestabilidad.event_pressure_loading")}
            {index?.generated_at ? (
              <span className="text-[var(--ink-3)] normal-case tracking-normal">
                {" · "}{t("routes-inestabilidad.asof", { date: index.generated_at.slice(0, 10) })}
              </span>
            ) : null}
          </p>
          <h1 className="text-2xl md:text-3xl font-semibold text-[var(--ink)] mb-3">
            {t("routes-inestabilidad.title")}
          </h1>
          <p className="text-sm text-[var(--ink-2)] leading-relaxed">
            {t("routes-inestabilidad.intro_before_relative")}
            <strong>{t("routes-inestabilidad.intro_relative_word")}</strong>
            {t("routes-inestabilidad.intro_after_relative")}
            <a href="/gobernanza/observatorio" className="underline hover:text-[var(--accent)]">
              {t("routes-inestabilidad.observatory_link")}
            </a>
            .
          </p>
        </header>

        {stats && view === "matrix" && (
          <div className="grid grid-cols-2 md:grid-cols-3 gap-3 mb-6">
            <div className="rounded-lg border border-[var(--border,rgba(127,127,127,0.2))] p-4">
              <div className="font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)] mb-1">{t("routes-inestabilidad.stat_highest_pressure")}</div>
              <div className="text-lg font-semibold text-[var(--ink)]">{countryName(stats.top.iso3, lang) || stats.top.name_es}</div>
              <div className="font-mono text-sm" style={{ color: pressureColor(stats.top.score) }}>{stats.top.score.toFixed(1)}</div>
            </div>
            <div className="rounded-lg border border-[var(--border,rgba(127,127,127,0.2))] p-4">
              <div className="font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)] mb-1">{t("routes-inestabilidad.stat_regional_mean")}</div>
              <div className="text-lg font-semibold text-[var(--ink)]">{stats.mean.toFixed(1)}</div>
              <div className="font-mono text-[11px] text-[var(--ink-3)]">/ 100</div>
            </div>
            <div className="rounded-lg border border-[var(--border,rgba(127,127,127,0.2))] p-4 col-span-2 md:col-span-1">
              <div className="font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)] mb-1">{t("routes-inestabilidad.stat_dominant_driver")}</div>
              <div className="text-lg font-semibold text-[var(--ink)]">{stats.topDriver[0]}</div>
              <div className="font-mono text-[11px] text-[var(--ink-3)]">{t("routes-inestabilidad.in_n_countries", { count: stats.topDriver[1] })}</div>
            </div>
          </div>
        )}

        {view === "matrix" && index && (
          <div className="rounded-lg border border-[var(--border,rgba(127,127,127,0.2))] overflow-hidden">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[var(--border,rgba(127,127,127,0.2))] text-[var(--ink-3)]">
                  <th className="text-left font-mono text-[10px] uppercase tracking-wider px-4 py-2.5 w-10">#</th>
                  <th className="text-left font-mono text-[10px] uppercase tracking-wider px-4 py-2.5">{t("routes-inestabilidad.th_country")}</th>
                  <th className="text-left font-mono text-[10px] uppercase tracking-wider px-4 py-2.5 w-1/3">{t("routes-inestabilidad.th_pressure")}</th>
                  <th className="text-left font-mono text-[10px] uppercase tracking-wider px-4 py-2.5 hidden md:table-cell">{t("routes-inestabilidad.th_driver")}</th>
                  <th className="text-left font-mono text-[10px] uppercase tracking-wider px-4 py-2.5 hidden sm:table-cell">{t("routes-inestabilidad.th_confidence")}</th>
                </tr>
              </thead>
              <tbody>
                {index.entries.map((e) => (
                  <tr
                    key={e.iso3}
                    onClick={() => openCountry(e.iso3)}
                    className="border-b border-[var(--border,rgba(127,127,127,0.1))] last:border-0 cursor-pointer hover:bg-[var(--surface-2,rgba(127,127,127,0.06))]"
                  >
                    <td className="px-4 py-2.5 font-mono text-[11px] text-[var(--ink-3)] tabular-nums">{e.rank}</td>
                    <td className="px-4 py-2.5 font-medium text-[var(--ink)]">{countryName(e.iso3, lang) || e.name_es}</td>
                    <td className="px-4 py-2.5"><Bar score={e.score} /></td>
                    <td className="px-4 py-2.5 text-[var(--ink-2)] text-[13px] hidden md:table-cell">{e.top_driver_es}</td>
                    <td className="px-4 py-2.5 font-mono text-[10px] uppercase text-[var(--ink-3)] hidden sm:table-cell">{t(`routes-inestabilidad.conf_${e.confidence}`)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {view === "detail" && active && (
          <div>
            <button
              onClick={() => setView("matrix")}
              className="font-mono text-[11px] uppercase tracking-wider text-[var(--accent)] mb-4 hover:underline"
            >
              ← {t("routes-inestabilidad.back_to_ranking")}
            </button>
            <div className="flex items-baseline gap-4 mb-6">
              <h2 className="text-2xl font-semibold text-[var(--ink)]">{countryName(active.iso3, lang) || active.name_es}</h2>
              <span className="font-mono text-2xl tabular-nums" style={{ color: pressureColor(active.score) }}>
                {active.score.toFixed(1)}
              </span>
              <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)]">
                {t("routes-inestabilidad.confidence_label", { level: t(`routes-inestabilidad.conf_${active.confidence}`) })}
              </span>
            </div>

            <div className="space-y-4">
              {active.components.map((comp) => (
                <div key={comp.key} className="rounded-lg border border-[var(--border,rgba(127,127,127,0.2))] p-4">
                  <div className="flex items-center justify-between mb-3">
                    <div>
                      <span className="font-medium text-[var(--ink)]">
                        {/* Components ship label_es/_en; pickLocalized keys off a bare base, so remap. */}
                        {pickLocalized({ label: comp.label_es, label_en: comp.label_en, label_pt: comp.label_pt }, "label", lang)}
                      </span>
                      <span className="font-mono text-[10px] text-[var(--ink-3)] ml-2">{t("routes-inestabilidad.weight_label", { pct: (comp.weight * 100).toFixed(0) })}</span>
                    </div>
                    <span className="font-mono text-sm tabular-nums" style={{ color: pressureColor(comp.score) }}>
                      {comp.score.toFixed(1)}
                    </span>
                  </div>
                  <div className="space-y-2">
                    {comp.indicators.map((ind) => {
                      const m = l10n(ind.id, ind.label_es, ind.unit);
                      return (
                        <div key={ind.id} className="flex items-center gap-3 text-[13px]">
                          <span className="flex-1 text-[var(--ink-2)]">
                            {m.label}
                            <span className="text-[var(--ink-3)]">
                              {" "}· {ind.value.toLocaleString(NUM_LOCALE[lang])} {m.unit} ({ind.year})
                              {ind.source_url && (
                                <>
                                  {" "}
                                  <a
                                    href={ind.source_url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="underline hover:text-[var(--accent)]"
                                    title={ind.source}
                                  >
                                    {t("routes-inestabilidad.source")}
                                  </a>
                                </>
                              )}
                            </span>
                          </span>
                          <span className="w-32"><Bar score={ind.pressure} /></span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            <p className="text-[12px] text-[var(--ink-3)] leading-relaxed mt-6 max-w-3xl">
              {active.methodology_es}
            </p>
          </div>
        )}

        {index && view === "matrix" && (
          <p className="text-[12px] text-[var(--ink-3)] leading-relaxed mt-6 max-w-3xl">
            {index.methodology_es}
          </p>
        )}
      </main>
    </div>
  );
}
