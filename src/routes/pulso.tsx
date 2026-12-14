import { useMemo, useState } from "react";
import { Link, useSearch } from "@tanstack/react-router";
import { useLang, useT } from "@/i18n/I18nProvider";
import { countryByIso } from "@/data/geographies";
import { countryName, paramName } from "@/lib/localize-geo";
import { PARAMETERS } from "@/data/parameters";
import { useTrendsIndex, directionGlyph, directionColor, sentimentColor, sentimentKey, fmtVolume } from "@/lib/social-trends";
import type { TrendsIndexEntry } from "@/types/trends";

/**
 * /pulso — the regional social-pulse board. Reads public/data/social-trends/_index.json
 * (the manifest + hot leaderboard baked by bake-trends.ts) and surfaces what's rising
 * across countries and parameters, filterable by parameter. Every cell links into the
 * country overview, where the cited topics + per-state breakdown live.
 *
 * Atlas weave: `?iso=` / `?country=` recorta the board to one country (same stitch
 * as sala `?c=` and observatorio `?country=`).
 */
export function PulsoPage() {
  const t = useT();
  const { lang } = useLang();
  const search = useSearch({ strict: false }) as { iso?: string; country?: string };
  const focusIso = (() => {
    const raw = (search.iso ?? search.country ?? "").trim().toUpperCase();
    return countryByIso(raw) ? raw : "";
  })();
  const { index, loaded } = useTrendsIndex();
  const [pillar, setPillar] = useState<string>("");

  const rows = useMemo(() => {
    if (!index) return [] as TrendsIndexEntry[];
    const base = index.hot.length ? index.hot : index.keys;
    let filtered = pillar ? base.filter((r) => r.parameter === pillar) : base;
    if (focusIso) filtered = filtered.filter((r) => r.geography_id === focusIso);
    return [...filtered].sort((a, b) => b.velocity - a.velocity || b.volume - a.volume).slice(0, 60);
  }, [index, pillar, focusIso]);

  return (
    <main className="min-h-[100svh] bg-[var(--bg)] text-[var(--ink)] px-5 sm:px-6 py-6 max-w-[1100px] mx-auto">
      <header className="mb-6">
        <div className="kicker text-[var(--ink-3)]">{t("pulse.kicker")}</div>
        <h1 className="text-3xl sm:text-4xl font-medium tracking-tight mt-1">{t("pulse.board.title")}</h1>
        <p className="text-[14px] text-[var(--ink-2)] mt-2 max-w-[60ch]">{t("pulse.board.subtitle")}</p>
        {focusIso && (
          <p className="text-[13px] text-[var(--accent)] mt-2">
            {t("pulse.board.subtitle")} · {countryName(focusIso, lang)} ({focusIso})
            {" · "}
            <Link to="/atlas/$iso" params={{ iso: focusIso } as never} className="hover:underline">
              atlas →
            </Link>
          </p>
        )}
        {index && (
          <p className="kicker text-[var(--ink-3)] mt-2" title={t("pulse.method.tip")}>
            {t("pulse.window", { days: index.window_days })}
            {index.generated_at ? <> · {t("pulse.asof", { date: index.generated_at.slice(0, 10) })}</> : null} · {t("pulse.platforms")}: {(index.platforms.length ? index.platforms : ["—"]).join(" · ")} · {t("pulse.method")} ⓘ
          </p>
        )}
        {index?.generated_at && Date.now() - Date.parse(index.generated_at) > (index.window_days || 7) * 86_400_000 && (
          <p className="text-[12px] text-[var(--warn,#c9803a)] mt-1">{t("pulse.stale_warning", { date: index.generated_at.slice(0, 10) })}</p>
        )}
      </header>

      {!loaded ? (
        <div className="kicker text-[var(--ink-3)]">{t("pulse.loading")}</div>
      ) : !index || !rows.length && !index.keys.length ? (
        <div className="border border-[var(--hairline)] px-4 py-6 bg-[var(--paper)] text-[13px] text-[var(--ink-2)]">
          {t("pulse.board.empty")}
        </div>
      ) : (
        <>
          {/* Parameter filter */}
          <div className="flex flex-wrap gap-1.5 mb-4">
            <FilterChip active={pillar === ""} onClick={() => setPillar("")} label={t("pulse.board.filter_all")} />
            {PARAMETERS.map((p) => (
              <FilterChip key={p.slug} active={pillar === p.slug} onClick={() => setPillar(p.slug)} label={paramName(p.slug, lang)} />
            ))}
          </div>

          {/* Hot board */}
          <div className="kicker text-[var(--ink-3)] mb-2">{t("pulse.board.hot")}</div>
          <ul className="divide-y divide-[var(--hairline)] border-y border-[var(--hairline)]">
            {rows.map((r, i) => (
              <li key={`${r.parameter}-${r.geography_id}`}>
                <Link
                  to="/atlas"
                  search={{ country: r.geography_id, parameter: r.parameter } as never}
                  className="grid grid-cols-[24px_1fr_auto] sm:grid-cols-[24px_minmax(0,1.3fr)_minmax(0,1.6fr)_auto_auto] gap-3 items-baseline px-1 py-2.5 hover:bg-[var(--paper-2)] transition-colors"
                >
                  <span className="font-mono text-[10px] text-[var(--ink-3)] tabular-nums">{(i + 1).toString().padStart(2, "0")}</span>
                  <div className="min-w-0">
                    <div className="text-[13px] text-[var(--ink)] truncate">{countryName(r.geography_id, lang)}</div>
                    <div className="kicker text-[var(--accent)] truncate">{paramName(r.parameter, lang)}</div>
                  </div>
                  <div className="min-w-0 hidden sm:block text-[12px] text-[var(--ink-2)] truncate" title={r.top_topic}>
                    {r.top_topic ? <>“{r.top_topic}”</> : <span className="text-[var(--ink-3)]">—</span>}
                  </div>
                  <div className="flex items-center gap-1.5 justify-end">
                    <span className="font-mono text-[11px]" style={{ color: directionColor(r.trend) }}>{directionGlyph(r.trend)}</span>
                    <span className="inline-block w-2 h-2 rounded-full" style={{ background: sentimentColor(r.mean_sentiment) }} title={t(`pulse.sentiment.${sentimentKey(r.mean_sentiment)}`)} />
                  </div>
                  <span className="font-mono text-[11px] tabular-nums text-[var(--ink-2)] text-right w-[52px]">{fmtVolume(r.volume)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </main>
  );
}

function FilterChip({ active, onClick, label }: { active: boolean; onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="text-[11px] px-2 py-1 border transition-colors"
      style={{
        color: active ? "var(--bg)" : "var(--ink-2)",
        background: active ? "var(--accent)" : "transparent",
        borderColor: active ? "var(--accent)" : "var(--hairline)",
      }}
    >
      {label}
    </button>
  );
}
