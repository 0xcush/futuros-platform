import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useLang, useT, type Lang } from "@/i18n/I18nProvider";
import { pickSuffixed } from "@/lib/localize-geo";
import { deepLinkFor, inferSourceKey } from "@/lib/source-registry";
import {
  costCountry,
  costRegional,
  type CostStudy,
  type TierId,
} from "@/lib/sovereign-cost-model";
import {
  CostPanel,
  countryName,
  PeerRow,
  RegionalPanel,
  StudyAppendix,
  TierSwitch,
} from "@/components/soberania/SovereignCost";

/**
 * /soberania-computo — Índice de Soberanía de Cómputo (ISC) plus the
 * CELAC-33 sovereign-stack cost study.
 *
 * ISC: scripts/bake-compute-sovereignty.ts, 25 countries, four components.
 * Cost: public/data/compute-sovereignty/cost-study.json (30 Sep 2026) run
 * through src/lib/sovereign-cost-model.ts. One country selection drives both.
 */

interface Localized { label_es: string; label_en?: string; label_pt?: string }
interface CompInput extends Localized { key: string; value: number; normalized: number; citation_id: string; component: string; }
interface CompScore extends Localized { key: string; weight: number; score: number | null; }
interface ISCRecord {
  geography_iso: string; country_name: string; isc: number; rank: number;
  components: CompScore[]; binding_constraint: (Localized & { key: string; score: number }) | null;
  inputs: CompInput[];
}
interface ISCIndex {
  title_es: string; title_en?: string; title_pt?: string;
  description_es: string; description_en?: string; description_pt?: string;
  methodology_es: string; methodology_en?: string; methodology_pt?: string;
  weights: (Localized & { key: string; weight: number })[];
  n_countries: number; records: ISCRecord[];
}

const COMP_COLOR: Record<string, string> = {
  energia_limpia: "#1baf7a",
  conectividad: "#3471ba",
  financiamiento: "#c98500",
  escala: "#4a3aa7",
};
function srcOf(cid: string): string { return (cid || "").split("-")[0].toUpperCase(); }

const NUM_LOCALE: Record<Lang, string> = { es: "es", en: "en-US", pt: "pt-BR" };

function isStudy(d: unknown): d is CostStudy {
  if (!d || typeof d !== "object") return false;
  const s = d as CostStudy;
  return Array.isArray(s.countries) && s.countries.length > 0 && !!s.params?.tiers;
}

export function SoberaniaComputoPage() {
  const t = useT();
  const { lang } = useLang();
  const [data, setData] = useState<ISCIndex | null>(null);
  const [study, setStudy] = useState<CostStudy | null>(null);
  const [iso, setIso] = useState<string>("URY");
  const [tier, setTier] = useState<TierId>("t3");

  useEffect(() => {
    let cancel = false;
    Promise.all([
      fetch("/data/compute-sovereignty/_index.json").then((r) => (r.ok ? r.json() : null)),
      fetch("/data/compute-sovereignty/cost-study.json").then((r) => (r.ok ? r.json() : null)),
    ]).then(([isc, raw]: [ISCIndex | null, unknown]) => {
      if (cancel) return;
      setData(isc);
      const next = isStudy(raw) ? raw : null;
      setStudy(next);
      if (isc?.records?.[0]) setIso(isc.records[0].geography_iso);
    }).catch(() => { if (!cancel) setData(null); });
    return () => { cancel = true; };
  }, []);

  const sel = useMemo(() => data?.records.find((r) => r.geography_iso === iso) ?? null, [data, iso]);
  const country = useMemo(() => study?.countries.find((c) => c.iso3 === iso) ?? null, [study, iso]);

  const costs = useMemo(() => {
    if (!study) return new Map<string, ReturnType<typeof costCountry>>();
    const m = new Map<string, ReturnType<typeof costCountry>>();
    for (const c of study.countries) m.set(c.iso3, costCountry(c, tier, study.params));
    return m;
  }, [study, tier]);

  const regional = useMemo(
    () => (study ? costRegional(study.countries, tier, study.params) : null),
    [study, tier],
  );

  const extremes = useMemo(() => {
    if (!study) return null;
    let hi: { name: string; pct: number } | null = null;
    let lo: { name: string; pct: number } | null = null;
    for (const c of study.countries) {
      const pctGdp = costs.get(c.iso3)?.pct_gdp_annual;
      if (pctGdp == null) continue;
      const name = countryName(c, lang);
      if (!hi || pctGdp > hi.pct) hi = { name, pct: pctGdp };
      if (!lo || pctGdp < lo.pct) lo = { name, pct: pctGdp };
    }
    return hi && lo ? { hi, lo } : null;
  }, [study, costs, lang]);

  const ordered = useMemo(() => {
    if (!study) return null;
    const rank = new Map((data?.records ?? []).map((r) => [r.geography_iso, r.rank]));
    return [...study.countries].sort((a, b) => {
      const ra = rank.get(a.iso3) ?? 1000;
      const rb = rank.get(b.iso3) ?? 1000;
      if (ra !== rb) return ra - rb;
      return countryName(a, lang).localeCompare(countryName(b, lang), lang);
    });
  }, [study, data, lang]);

  const bottlenecks = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of data?.records ?? []) {
      const b = pickSuffixed(r.binding_constraint ?? undefined, "label", lang);
      if (b) m.set(b, (m.get(b) ?? 0) + 1);
    }
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [data, lang]);

  return (
    <main className="min-h-[100svh] bg-bg text-ink px-5 sm:px-6 py-6 sm:py-8 pb-24 md:pb-12">
      <div className="max-w-[1100px] mx-auto">
        <nav className="kicker mb-6 flex items-baseline gap-2">
          <Link to="/atlas" className="text-ink-mute hover:text-ink">{t("routes-soberania-computo.breadcrumb_atlas")}</Link>
          <span className="text-ink-dim">/</span>
          <span className="text-ink">{t("routes-soberania-computo.breadcrumb_compute_sovereignty")}</span>
        </nav>

        <header className="mb-7">
          <h1 className="text-3xl md:text-4xl font-medium tracking-tight mb-3">
            {t("routes-soberania-computo.hero_title")}
          </h1>
          <p className="text-ink-mute leading-relaxed max-w-3xl">
            {t("routes-soberania-computo.intro_part1")} <strong className="text-ink">{t("routes-soberania-computo.intro_clean_energy")}</strong> +{" "}
            <strong className="text-ink">{t("routes-soberania-computo.intro_connectivity")}</strong> + <strong className="text-ink">{t("routes-soberania-computo.intro_capital")}</strong>.
            {" "}{t("routes-soberania-computo.intro_part2")} <em>{t("routes-soberania-computo.intro_binding_constraint")}</em>{t("routes-soberania-computo.intro_part3")}
          </p>
          <p className="text-ink-mute leading-relaxed max-w-3xl mt-3">
            {t("routes-soberania-computo.intro_cost")}
          </p>
          <p className="text-xs text-ink-dim mt-3">
            <Link to="/economia-agi" className="text-accent hover:underline">
              {t("routes-soberania-computo.related_lens_prefix")} <strong className="text-ink">{t("routes-soberania-computo.related_lens_name")}</strong>
            </Link>{" "}
            {t("routes-soberania-computo.related_lens_suffix")}
          </p>
        </header>

        {!data ? (
          <div className="panel-soft p-8 text-center text-ink-mute text-sm">{t("routes-soberania-computo.loading")}</div>
        ) : (
          <>
            <div className="panel-soft p-4 mb-5">
              <div className="kicker text-ink-dim mb-2">{t("routes-soberania-computo.bottleneck_distribution_label")}</div>
              <div className="flex flex-wrap gap-x-5 gap-y-1.5">
                {bottlenecks.map(([label, n]) => (
                  <span key={label} className="text-xs text-ink-mute">
                    <span className="font-mono text-ink text-sm">{n}</span> · {label}
                  </span>
                ))}
              </div>
            </div>

            {study ? <TierSwitch tier={tier} onChange={setTier} /> : null}
            {study ? <PeerRow study={study} /> : null}

            <div className="grid lg:grid-cols-[300px_1fr] gap-5">
              <aside className="lg:border-r lg:border-line lg:pr-4">
                <div className="kicker text-ink-dim mb-2">
                  {ordered
                    ? t("routes-soberania-computo.ranking_with_cost", { n: ordered.length })
                    : t("routes-soberania-computo.ranking_label")}
                </div>
                <ul className="space-y-0.5 max-h-[72vh] overflow-y-auto scroll-thin">
                  {ordered ? (
                    ordered.map((c, i) => {
                      const rec = data.records.find((r) => r.geography_iso === c.iso3);
                      const prev = ordered[i - 1];
                      const divider = !rec && (i === 0 || data.records.some((r) => r.geography_iso === prev.iso3));
                      const s = c.iso3 === iso;
                      const gdp = costs.get(c.iso3)?.pct_gdp_annual;
                      return (
                        <li key={c.iso3}>
                          {divider ? (
                            <div className="kicker text-ink-dim px-2 pt-3 pb-1">{t("routes-soberania-computo.outside_index")}</div>
                          ) : null}
                          <button type="button" onClick={() => setIso(c.iso3)}
                            className={`w-full text-left px-2 py-1.5 rounded-[2px] flex items-center gap-2 ${s ? "bg-accent/10" : "hover:bg-bg-soft"}`}>
                            <span className="font-mono text-[10px] text-ink-dim w-5 text-right">{rec ? rec.rank : "—"}</span>
                            <span className={`text-xs truncate flex-1 ${s ? "text-accent" : "text-ink"}`}>{countryName(c, lang)}</span>
                            <span className="font-mono text-[10px] tabular-nums text-ink-mute w-8 text-right">{rec ? rec.isc : "—"}</span>
                            <span className="font-mono text-[10px] tabular-nums text-ink w-12 text-right">
                              {gdp != null ? `${gdp.toLocaleString(NUM_LOCALE[lang], { maximumFractionDigits: gdp >= 1 ? 1 : 2 })}%` : ""}
                            </span>
                          </button>
                        </li>
                      );
                    })
                  ) : (
                    data.records.map((r) => {
                      const s = r.geography_iso === iso;
                      return (
                        <li key={r.geography_iso}>
                          <button type="button" onClick={() => setIso(r.geography_iso)}
                            className={`w-full text-left px-2 py-1.5 rounded-[2px] flex items-center gap-2 ${s ? "bg-accent/10" : "hover:bg-bg-soft"}`}>
                            <span className="font-mono text-[10px] text-ink-dim w-5 text-right">{r.rank}</span>
                            <span className={`text-xs truncate flex-1 ${s ? "text-accent" : "text-ink"}`}>{r.country_name}</span>
                            <span className="h-1.5 rounded-full" style={{ width: `${Math.max(4, r.isc * 0.6)}px`, background: s ? "var(--accent)" : "var(--ink-3)" }} />
                            <span className="font-mono text-[10px] tabular-nums text-ink-mute w-8 text-right">{r.isc}</span>
                          </button>
                        </li>
                      );
                    })
                  )}
                </ul>
              </aside>

              <section className="min-w-0">
                {sel ? <ISCDetail rec={sel} best={data.records[0]} /> : country ? (
                  <div className="space-y-3">
                    <h2 className="text-xl font-medium text-ink">{countryName(country, lang)}</h2>
                    <p className="text-sm text-ink-mute leading-relaxed">{t("routes-soberania-computo.no_isc", { country: countryName(country, lang) })}</p>
                  </div>
                ) : null}
                {study && country && costs.get(country.iso3) ? (
                  <CostPanel country={country} result={costs.get(country.iso3)!} params={study.params} benchmarks={study.benchmarks} />
                ) : study ? null : (
                  <p className="text-xs text-ink-dim mt-4">{t("routes-soberania-computo.cost_loading")}</p>
                )}
              </section>
            </div>

            {regional && extremes ? (
              <RegionalPanel regional={regional} hi={extremes.hi} lo={extremes.lo} tier={tier} />
            ) : null}
            {study ? <StudyAppendix study={study} /> : null}

            <details className="panel-soft p-4 mt-5">
              <summary className="cursor-pointer text-sm text-ink-mute hover:text-ink">{t("routes-soberania-computo.methodology_summary")}</summary>
              <p className="text-xs text-ink-mute leading-relaxed mt-3">{pickSuffixed(data, "methodology", lang)}</p>
              <p className="text-xs text-ink-mute leading-relaxed mt-2">{pickSuffixed(data, "description", lang)}</p>
              <div className="flex flex-wrap gap-3 mt-3 font-mono text-[11px]">
                {data.weights.map((w) => (
                  <span key={w.key} className="text-ink-mute">
                    <span style={{ color: COMP_COLOR[w.key] }}>■</span> {pickSuffixed(w, "label", lang)} {Math.round(w.weight * 100)}%
                  </span>
                ))}
              </div>
            </details>
          </>
        )}
      </div>
    </main>
  );
}

function ISCDetail({ rec, best }: { rec: ISCRecord; best: ISCRecord }) {
  const t = useT();
  const { lang } = useLang();
  return (
    <div className="space-y-5">
      <div className="flex items-baseline justify-between flex-wrap gap-2">
        <h2 className="text-xl font-medium text-ink">
          #{rec.rank} {rec.country_name} · <span className="font-mono text-accent">ISC {rec.isc}</span>
        </h2>
        {rec.binding_constraint && (
          <span className="font-mono text-[10px] uppercase tracking-wide px-2 py-0.5 border rounded-[2px]"
            style={{ color: COMP_COLOR[rec.binding_constraint.key], borderColor: `color-mix(in srgb, ${COMP_COLOR[rec.binding_constraint.key]} 40%, transparent)` }}
            title={t("routes-soberania-computo.binding_constraint_tooltip")}>
            {t("routes-soberania-computo.binding_constraint_badge", { label: pickSuffixed(rec.binding_constraint, "label", lang), score: rec.binding_constraint.score })}
          </span>
        )}
      </div>

      <div className="panel-soft p-4 space-y-3">
        <div className="kicker text-ink-dim">{t("routes-soberania-computo.components_label")}</div>
        {rec.components.map((c) => {
          const color = COMP_COLOR[c.key] ?? "var(--ink-3)";
          const isBind = rec.binding_constraint?.key === c.key;
          return (
            <div key={c.key} className="grid grid-cols-[1fr_2.5fr_auto] items-center gap-x-3">
              <span className={`text-xs ${isBind ? "text-ink" : "text-ink-mute"}`}>
                {pickSuffixed(c, "label", lang)} <span className="text-ink-dim font-mono text-[10px]">{Math.round(c.weight * 100)}%</span>
              </span>
              <div className="h-2.5 bg-bg-soft rounded-[2px] overflow-hidden">
                <div className="h-full rounded-[2px]" style={{ width: `${c.score ?? 0}%`, background: color, opacity: isBind ? 1 : 0.7 }} />
              </div>
              <span className="font-mono text-[11px] tabular-nums text-right w-10" style={{ color }}>{c.score ?? "—"}</span>
            </div>
          );
        })}
      </div>

      <div className="panel-soft p-4">
        <div className="kicker text-ink-dim mb-3">{t("routes-soberania-computo.inputs_label")}</div>
        <ul className="grid sm:grid-cols-2 gap-x-6 gap-y-1.5">
          {rec.inputs.map((i) => {
            const known = inferSourceKey(i.citation_id) !== "UNKNOWN";
            const href = known ? deepLinkFor(i.citation_id) : null;
            const shown = typeof i.value === "number"
              ? (i.value >= 1000 ? Math.round(i.value).toLocaleString(NUM_LOCALE[lang]) : i.value.toFixed(1))
              : i.value;
            return (
              <li key={i.key} className="flex items-baseline justify-between gap-2 text-xs">
                <span className="text-ink-mute truncate">{pickSuffixed(i, "label", lang)}</span>
                <span className="font-mono tabular-nums text-ink whitespace-nowrap">
                  {href ? (
                    <a href={href} target="_blank" rel="noreferrer" className="text-accent hover:underline">{shown}</a>
                  ) : shown}
                  <span className="text-ink-dim ml-1.5 text-[9px]" title={t("routes-soberania-computo.normalized")}>{Math.round(i.normalized)}</span>
                  <span className="text-ink-dim ml-1.5 text-[9px]" title={i.citation_id}>{srcOf(i.citation_id)}</span>
                </span>
              </li>
            );
          })}
        </ul>
      </div>

      {rec.rank > 1 && (
        <p className="text-[11px] text-ink-dim font-mono leading-relaxed">
          {t("routes-soberania-computo.gap_summary", {
            leader: best.country_name,
            leaderIsc: best.isc,
            country: rec.country_name,
            gap: Math.round((best.isc - rec.isc) * 10) / 10,
            constraint: pickSuffixed(rec.binding_constraint ?? undefined, "label", lang).toLocaleLowerCase(lang),
          })}
        </p>
      )}
    </div>
  );
}
