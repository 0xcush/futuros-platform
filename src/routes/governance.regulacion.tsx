import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { GovernanceNav } from "@/components/governance/GovernanceNav";
import { TopNav } from "@/components/TopNav";
import { useLang, useT } from "@/i18n/I18nProvider";
import { ProvenanceFooter } from "@/components/governance/ProvenanceFooter";
import { countryByIso } from "@/data/geographies";
import { countryName, paramAbbrev, paramName } from "@/lib/localize-geo";
import { externalReferences } from "@/lib/regulation-references";
import type {
  RegStatus,
  RegulationIndex,
  RegulationCell,
  RegulationAnalytics,
} from "@/types/regulation";

const I18N_PREFIX = "routes-governance-regulacion";

const STATUS_TONE: Record<RegStatus, { color: string }> = {
  "in-effect": { color: "var(--accent)" },
  partial: { color: "var(--accent-2)" },
  proposed: { color: "var(--warn)" },
  draft: { color: "var(--warn)" },
  repealed: { color: "var(--ink-3)" },
  none: { color: "var(--ink-3)" },
};

const STATUS_SUFFIX: Record<RegStatus, string> = {
  "in-effect": "status_in_effect",
  partial: "status_partial",
  proposed: "status_proposed",
  draft: "status_draft",
  repealed: "status_repealed",
  none: "status_none",
};

const TYPE_SUFFIX: Record<string, string> = {
  constitution: "type_constitution", law: "type_law", code: "type_code", decree: "type_decree",
  regulation: "type_regulation", resolution: "type_resolution", strategy: "type_strategy",
  treaty: "type_treaty", standard: "type_standard", bill: "type_bill",
};

type View = "matriz" | "ranking" | "tendencia";

function StatusDot({ status, withLabel }: { status: RegStatus; withLabel?: boolean }) {
  const t = useT();
  const s = STATUS_TONE[status];
  return (
    <span className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider">
      <span className="inline-block w-1.5 h-1.5 rounded-full" style={{ backgroundColor: s.color }} />
      {withLabel && <span style={{ color: s.color }}>{t(`${I18N_PREFIX}.${STATUS_SUFFIX[status]}`)}</span>}
    </span>
  );
}

/** Lightweight inline SVG year-histogram (no chart dep). */
function YearBars({ data, height = 64 }: { data: { year: number; count: number }[]; height?: number }) {
  const t = useT();
  if (!data.length) return null;
  const max = Math.max(...data.map((d) => d.count), 1);
  const W = 100, gap = 0.6;
  const bw = (W - gap * (data.length - 1)) / data.length;
  const first = data[0].year, last = data[data.length - 1].year;
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${height}`} preserveAspectRatio="none" className="w-full" style={{ height }}>
        {data.map((d, i) => {
          const h = (d.count / max) * (height - 2);
          return (
            <rect key={d.year} x={i * (bw + gap)} y={height - h} width={bw} height={h}
              fill="var(--accent)" opacity={0.45 + 0.55 * (d.count / max)}>
              <title>{d.year}: {d.count}</title>
            </rect>
          );
        })}
      </svg>
      <div className="flex justify-between font-mono text-[9px] text-[var(--ink-3)] mt-1">
        <span>{first}</span><span>{t(`${I18N_PREFIX}.year_peak`, { max })}</span><span>{last}</span>
      </div>
    </div>
  );
}

/** Horizontal score bar (0–100). */
function HBar({ value, color = "var(--accent)" }: { value: number; color?: string }) {
  return (
    <span className="inline-block align-middle h-1.5 rounded-full bg-[var(--hairline)] w-full relative overflow-hidden">
      <span className="absolute left-0 top-0 h-full rounded-full" style={{ width: `${Math.max(0, Math.min(100, value))}%`, backgroundColor: color }} />
    </span>
  );
}

export function RegulacionPage() {
  const t = useT();
  const { lang } = useLang();
  const navigate = useNavigate();
  const search = useSearch({ strict: false }) as { country?: string; iso?: string };
  const [index, setIndex] = useState<RegulationIndex | null>(null);
  const [analytics, setAnalytics] = useState<RegulationAnalytics | null>(null);
  const [activeIso, setActiveIso] = useState<string | null>(null);
  const [detailCells, setDetailCells] = useState<RegulationCell[] | null>(null);
  const [view, setView] = useState<View>("matriz");
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<RegStatus | null>(null);

  useEffect(() => {
    void fetch("/data/regulation/_index.json").then((r) => r.json()).then(setIndex);
    void fetch("/data/regulation/_analytics.json").then((r) => r.json()).then(setAnalytics).catch(() => {});
  }, []);

  // Atlas weave: ?country= / ?iso= opens the country profile (same stitch as observatorio).
  const urlIso = (() => {
    const raw = (search.country ?? search.iso ?? "").trim().toUpperCase();
    return countryByIso(raw) ? raw : null;
  })();

  useEffect(() => {
    if (urlIso && activeIso !== urlIso) setActiveIso(urlIso);
    if (!urlIso && activeIso && !(search.country || search.iso)) {
      // keep local selection when URL cleared only via closeCountry
    }
  }, [urlIso, activeIso, search.country, search.iso]);

  useEffect(() => {
    if (!activeIso || !index) {
      if (!activeIso) setDetailCells(null);
      return;
    }
    let cancelled = false;
    setDetailCells(null);
    const rows = index.cells.filter((c) => c.iso3 === activeIso && c.instrument_count > 0);
    void Promise.all(
      rows.map((r) =>
        fetch(`/data/regulation/${r.pillar}__${activeIso}.json`)
          .then((res) => (res.ok ? res.json() : null))
          .catch(() => null),
      ),
    ).then((cells) => {
      if (!cancelled) setDetailCells(cells.filter(Boolean) as RegulationCell[]);
    });
    return () => {
      cancelled = true;
    };
  }, [activeIso, index]);

  const cellMap = useMemo(() => {
    const m: Record<string, Record<string, { framework_status: RegStatus; instrument_count: number; latest_year?: number | null }>> = {};
    if (!index) return m;
    for (const c of index.cells) {
      (m[c.iso3] ??= {})[c.pillar] = { framework_status: c.framework_status, instrument_count: c.instrument_count, latest_year: c.latest_year };
    }
    return m;
  }, [index]);

  const icrByIso = useMemo(() => {
    const m: Record<string, RegulationAnalytics["icr"][number]> = {};
    for (const r of analytics?.icr ?? []) m[r.iso3] = r;
    return m;
  }, [analytics]);

  const summary = useMemo(() => {
    if (!index) return null;
    const inEffectCells = index.cells.filter((c) => c.framework_status === "in-effect").length;
    const medianIcr = analytics?.icr.length
      ? analytics.icr.map((r) => r.icr).sort((a, b) => a - b)[Math.floor(analytics.icr.length / 2)]
      : null;
    return {
      instruments: index.instrument_count,
      countries: index.by_country.filter((c) => c.instrument_count > 0).length,
      pillars: index.by_pillar.filter((p) => p.instrument_count > 0).length,
      sources: index.source_count,
      inEffectCells,
      totalCells: index.cells.length,
      medianIcr,
    };
  }, [index, analytics]);

  function openCountry(iso: string) {
    setActiveIso(iso);
    void navigate({
      to: "/governance/regulacion",
      search: { country: iso } as never,
      replace: true,
    });
  }

  function closeCountry() {
    setActiveIso(null);
    setDetailCells(null);
    void navigate({
      to: "/governance/regulacion",
      search: {} as never,
      replace: true,
    });
  }

  // `index.countries[].name` is baked Spanish, so the row label and the sort both
  // resolve through the roster instead. The search still matches the
  // baked Spanish string too — typing "Brasil" in English mode must still work.
  const countries = useMemo(() => {
    const list = index ? [...index.countries] : [];
    const q = query.trim().toLowerCase();
    const label = (c: { iso3: string; name: string }) => countryName(c.iso3, lang) || c.name;
    return list
      .filter(
        (c) =>
          !q ||
          label(c).toLowerCase().includes(q) ||
          c.name.toLowerCase().includes(q) ||
          c.iso3.toLowerCase().includes(q),
      )
      .sort((a, b) => label(a).localeCompare(label(b), lang));
  }, [index, query, lang]);
  const pillars = index?.pillars ?? [];

  return (
    <div className="min-h-[100svh] flex flex-col bg-[var(--bg)]">
      <TopNav crumb={`${t("nav.governance")} · ${t(`${I18N_PREFIX}.crumb`)}`} />
      <GovernanceNav />

      <main className="max-w-[1400px] mx-auto px-6 py-8 pb-24 md:pb-12 w-full">
        <header className="mb-6 max-w-3xl">
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-[var(--accent)] mb-3">
            {t(`${I18N_PREFIX}.eyebrow`)}
          </p>
          <h1 className="text-[24px] md:text-[28px] leading-tight text-[var(--ink)] mb-3">
            {t(`${I18N_PREFIX}.title`)}
          </h1>
          <p className="text-[14px] leading-7 text-[var(--ink-2)]">
            {t(`${I18N_PREFIX}.intro_before_em`)}
            <em> {t(`${I18N_PREFIX}.intro_sin_marco`)}</em>
            {t(`${I18N_PREFIX}.intro_after_em`)}
          </p>
          <Link
            to="/gobernanza/regulacion/instrumentos"
            className="mt-3 inline-block font-mono text-[10px] uppercase tracking-wider text-[var(--accent)] hover:text-[var(--accent-2)]"
          >
            {t(`${I18N_PREFIX}.browse_instruments`)}
          </Link>
        </header>

        {summary && (
          <section className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-3 mb-6">
            <Tile label={t(`${I18N_PREFIX}.tile_instruments`)} value={summary.instruments} />
            <Tile label={t(`${I18N_PREFIX}.tile_countries`)} value={summary.countries} tone="accent" />
            <Tile label={t(`${I18N_PREFIX}.tile_pillars`)} value={summary.pillars} tone="accent" />
            {/* only informative when it differs from the total (otherwise a constant) */}
            {summary.inEffectCells < summary.totalCells && (
              <Tile label={t(`${I18N_PREFIX}.tile_in_effect`)} value={summary.inEffectCells} tone="accent" />
            )}
            {summary.medianIcr != null && <Tile label={t(`${I18N_PREFIX}.tile_median_icr`)} value={summary.medianIcr} />}
            <Tile label={t(`${I18N_PREFIX}.tile_sources`)} value={summary.sources} />
          </section>
        )}

        {/* country profile takes over when a country is selected */}
        {activeIso ? (
          <CountryProfile
            iso={activeIso}
            cells={detailCells}
            icr={icrByIso[activeIso]}
            onBack={closeCountry}
          />
        ) : (
          <>
            {/* view switcher */}
            <div className="flex items-center gap-1 mb-5 border-b border-[var(--hairline)]">
              {(["matriz", "ranking", "tendencia"] as View[]).map((v) => (
                <button key={v} type="button" onClick={() => setView(v)}
                  className={`px-3 h-9 font-mono text-[11px] uppercase tracking-wider border-b-2 -mb-px transition-colors ${
                    view === v ? "border-[var(--accent)] text-[var(--ink)]" : "border-transparent text-[var(--ink-3)] hover:text-[var(--ink)]"
                  }`}>
                  {v === "matriz" ? t(`${I18N_PREFIX}.tab_matriz`) : v === "ranking" ? t(`${I18N_PREFIX}.tab_ranking`) : t(`${I18N_PREFIX}.tab_tendencia`)}
                </button>
              ))}
            </div>

            {view === "matriz" && index && (
              <MatrixView
                index={index} cellMap={cellMap} countries={countries} pillars={pillars}
                query={query} setQuery={setQuery} statusFilter={statusFilter} setStatusFilter={setStatusFilter}
                onOpen={openCountry}
              />
            )}

            {view === "ranking" && analytics && <RankingView analytics={analytics} onOpen={openCountry} />}

            {view === "tendencia" && analytics && <TendenciaView analytics={analytics} />}

            {/* Source registry */}
            {index && view === "matriz" && (
              <section className="mt-10">
                <h2 className="font-mono text-[11px] uppercase tracking-[0.2em] text-[var(--ink-3)] mb-3">
                  {t(`${I18N_PREFIX}.sources_heading`, { count: index.sources.length })}
                </h2>
                <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {index.sources.map((s) => (
                    <a key={s.key} href={s.url} target="_blank" rel="noreferrer"
                      className="block bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-3 hover:border-[var(--accent)]/50 transition-colors">
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="text-[13px] text-[var(--ink)]">{s.name}</span>
                        <span className="font-mono text-[9px] uppercase tracking-wider"
                          style={{ color: s.status === "wired" ? "var(--accent)" : "var(--ink-3)" }}>
                          {s.status === "wired" ? t(`${I18N_PREFIX}.source_active`) : t(`${I18N_PREFIX}.source_queued`)}
                        </span>
                      </div>
                      {s.note && <p className="text-[11px] leading-5 text-[var(--ink-2)] line-clamp-2">{s.note}</p>}
                    </a>
                  ))}
                </div>
              </section>
            )}
          </>
        )}

        <ProvenanceFooter
          model="claude-opus-4-8"
          ranAt={index?.generated_at?.slice(0, 10) ?? "2026-06-14"}
        />
      </main>
    </div>
  );
}

// ─── Matrix view ─────────────────────────────────────────────────────────────
function MatrixView({
  index, cellMap, countries, pillars, query, setQuery, statusFilter, setStatusFilter, onOpen,
}: {
  index: RegulationIndex;
  cellMap: Record<string, Record<string, { framework_status: RegStatus; instrument_count: number; latest_year?: number | null }>>;
  countries: { iso3: string; name: string }[];
  pillars: { slug: string; label: string }[];
  query: string; setQuery: (s: string) => void;
  statusFilter: RegStatus | null; setStatusFilter: (s: RegStatus | null) => void;
  onOpen: (iso: string) => void;
}) {
  const t = useT();
  const { lang } = useLang();
  // Only offer status chips that exist in the data; a one-status legend filters nothing.
  const presentStatuses = useMemo(() => {
    const present = new Set(index.cells.map((c) => c.framework_status));
    return (["in-effect", "partial", "proposed", "draft", "repealed", "none"] as RegStatus[]).filter((s) => present.has(s));
  }, [index]);
  return (
    <>
      <div className="flex flex-wrap items-center gap-3 mb-4">
        <input
          value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t(`${I18N_PREFIX}.search_country`)}
          className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] px-3 h-8 text-[12px] text-[var(--ink)] w-44 focus:outline-none focus:border-[var(--accent)]"
        />
        {presentStatuses.length > 1 && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {presentStatuses.map((s) => (
              <button key={s} type="button" onClick={() => setStatusFilter(statusFilter === s ? null : s)}
                className={`transition-opacity ${statusFilter && statusFilter !== s ? "opacity-40" : ""}`}>
                <StatusDot status={s} withLabel />
              </button>
            ))}
            {statusFilter && (
              <button type="button" onClick={() => setStatusFilter(null)}
                className="font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)] hover:text-[var(--ink)]">{t(`${I18N_PREFIX}.clear`)}</button>
            )}
          </div>
        )}
      </div>

      <div className="overflow-x-auto -mx-6 px-6" style={{ WebkitOverflowScrolling: "touch" }}>
        <table className="w-full min-w-[860px] text-[12px] border-collapse">
          <thead>
            <tr className="border-b border-[var(--hairline)]">
              <th className="text-left py-2 pr-3 font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)] sticky left-0 bg-[var(--bg)]">{t(`${I18N_PREFIX}.th_country`)}</th>
              {pillars.map((p) => (
                <th key={p.slug} title={paramName(p.slug, lang)} className="text-center py-2 px-1.5 font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)] whitespace-nowrap">
                  {paramAbbrev(p.slug, lang)}
                </th>
              ))}
              <th className="text-right py-2 pl-3 font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)]">Σ</th>
            </tr>
          </thead>
          <tbody>
            {countries.map((c) => {
              const total = pillars.reduce((n, p) => n + (cellMap[c.iso3]?.[p.slug]?.instrument_count ?? 0), 0);
              return (
                <tr key={c.iso3} className="border-b border-[var(--hairline)]/70 hover:bg-[var(--paper)]/60 transition-colors">
                  <td className="py-2 pr-3 text-[var(--ink)] sticky left-0 bg-[var(--bg)]">
                    <button type="button" onClick={() => onOpen(c.iso3)} className="text-left hover:text-[var(--accent)] whitespace-nowrap">
                      {countryName(c.iso3, lang) || c.name} <span className="font-mono text-[9px] text-[var(--ink-3)]">{countryByIso(c.iso3)?.iso2}</span>
                    </button>
                  </td>
                  {pillars.map((p) => {
                    const cell = cellMap[c.iso3]?.[p.slug];
                    const count = cell?.instrument_count ?? 0;
                    const dim = statusFilter ? (cell?.framework_status ?? "none") !== statusFilter : false;
                    if (!count) {
                      return <td key={p.slug} className={`py-2 px-1.5 text-center text-[var(--ink-3)] ${statusFilter && statusFilter !== "none" ? "opacity-30" : ""}`}>·</td>;
                    }
                    return (
                      <td key={p.slug} className={`py-2 px-1.5 text-center transition-opacity ${dim ? "opacity-20" : ""}`}>
                        <a href={`/atlas?country=${c.iso3}&parameter=${p.slug}`}
                          title={t(`${I18N_PREFIX}.cell_title`, { country: countryName(c.iso3, lang) || c.name, pillar: paramName(p.slug, lang), count, status: t(`${I18N_PREFIX}.${STATUS_SUFFIX[cell!.framework_status]}`) })}
                          className="inline-flex items-center justify-center gap-1 hover:opacity-80">
                          <span className="inline-block w-2 h-2 rounded-full" style={{ backgroundColor: STATUS_TONE[cell!.framework_status].color }} />
                          <span className="font-mono text-[10px] text-[var(--ink-2)] tabular-nums">{count}</span>
                        </a>
                      </td>
                    );
                  })}
                  <td className="py-2 pl-3 text-right font-mono text-[11px] text-[var(--ink-2)] tabular-nums">{total}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-3 font-mono text-[10px] text-[var(--ink-3)]">
        {t(`${I18N_PREFIX}.matrix_hint`, { count: index.instrument_count })}
      </p>
    </>
  );
}

// ─── Ranking (ICR) view ──────────────────────────────────────────────────────
function RankingView({ analytics, onOpen }: { analytics: RegulationAnalytics; onOpen: (iso: string) => void }) {
  const t = useT();
  const { lang } = useLang();
  const maxIcr = Math.max(...analytics.icr.map((r) => r.icr), 1);
  return (
    <section>
      <div className="max-w-3xl mb-5">
        <h2 className="text-[18px] text-[var(--ink)] mb-1">{t(`${I18N_PREFIX}.ranking_heading`)}</h2>
        <p className="text-[13px] leading-6 text-[var(--ink-2)]">{analytics.description_es}</p>
        <p className="mt-2 font-mono text-[10px] text-[var(--ink-3)]">{analytics.methodology_es}</p>
      </div>
      <div className="space-y-1.5">
        {analytics.icr.map((r) => (
          <button key={r.iso3} type="button" onClick={() => onOpen(r.iso3)}
            className="w-full grid grid-cols-[2rem_9rem_1fr_auto] items-center gap-3 px-2 py-2 rounded-[2px] hover:bg-[var(--paper)]/60 text-left transition-colors">
            <span className="font-mono text-[11px] text-[var(--ink-3)] tabular-nums">#{r.rank}</span>
            <span className="text-[13px] text-[var(--ink)] truncate">{countryName(r.iso3, lang) || r.country}</span>
            <span className="flex items-center gap-2">
              <span className="flex-1"><HBar value={(r.icr / maxIcr) * 100} /></span>
              <span className="font-mono text-[12px] text-[var(--ink)] tabular-nums w-8 text-right">{r.icr}</span>
            </span>
            <span className="font-mono text-[10px] text-[var(--ink-3)] whitespace-nowrap">
              {t(`${I18N_PREFIX}.ranking_pillars`, { covered: r.covered_pillars })}
              {r.gaps.length ? t(`${I18N_PREFIX}.ranking_gaps`, { count: r.gaps.length }) : t(`${I18N_PREFIX}.ranking_no_gaps`)}
            </span>
          </button>
        ))}
      </div>
      <div className="mt-4 flex flex-wrap gap-4 font-mono text-[10px] text-[var(--ink-3)]">
        {analytics.weights.map((w) => (
          <span key={w.key}>{w.label_es}: {Math.round(w.weight * 100)}%</span>
        ))}
      </div>
    </section>
  );
}

// ─── Tendencia view ──────────────────────────────────────────────────────────
function TendenciaView({ analytics }: { analytics: RegulationAnalytics }) {
  const t = useT();
  const recent = analytics.by_year.filter((d) => d.year >= 1995);
  const maxType = Math.max(...analytics.by_type.map((tt) => tt.count), 1);
  return (
    <section className="grid lg:grid-cols-3 gap-6">
      <div className="lg:col-span-2">
        <h2 className="text-[16px] text-[var(--ink)] mb-1">{t(`${I18N_PREFIX}.tendencia_heading`)}</h2>
        <p className="text-[12px] text-[var(--ink-2)] mb-3">
          {t(`${I18N_PREFIX}.tendencia_desc`, { end: recent.length ? recent[recent.length - 1].year : t(`${I18N_PREFIX}.today`) })}
        </p>
        <YearBars data={recent} height={120} />
      </div>
      <div>
        <h2 className="text-[16px] text-[var(--ink)] mb-3">{t(`${I18N_PREFIX}.by_type_heading`)}</h2>
        <div className="space-y-2">
          {analytics.by_type.map((tt) => (
            <div key={tt.type}>
              <div className="flex items-baseline justify-between mb-0.5">
                <span className="text-[12px] text-[var(--ink-2)] capitalize">{TYPE_SUFFIX[tt.type] ? t(`${I18N_PREFIX}.${TYPE_SUFFIX[tt.type]}`) : tt.type}</span>
                <span className="font-mono text-[11px] text-[var(--ink-3)] tabular-nums">{tt.count}</span>
              </div>
              <HBar value={(tt.count / maxType) * 100} color="var(--accent-2)" />
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

// ─── Country profile ─────────────────────────────────────────────────────────
function CountryProfile({
  iso, cells, icr, onBack,
}: {
  iso: string;
  cells: RegulationCell[] | null;
  icr?: RegulationAnalytics["icr"][number];
  onBack: () => void;
}) {
  const t = useT();
  const { lang } = useLang();
  const country = countryByIso(iso);
  const timeline = useMemo(() => {
    if (!cells) return [];
    const hist: Record<number, number> = {};
    for (const c of cells) for (const i of c.instruments) {
      const m = i.enacted ? String(i.enacted).match(/\b(19|20)\d{2}\b/) : null;
      if (m) { const y = Number(m[0]); if (y >= 1995) hist[y] = (hist[y] || 0) + 1; }
    }
    return Object.keys(hist).map(Number).sort((a, b) => a - b).map((y) => ({ year: y, count: hist[y] }));
  }, [cells]);

  return (
    <section>
      <div className="flex items-baseline gap-3 mb-5">
        <h2 className="text-[22px] text-[var(--ink)]">{countryName(iso, lang) || iso}</h2>
        <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)]">{country?.iso2}</span>
        <button type="button" onClick={onBack}
          className="ml-auto font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)] hover:text-[var(--ink)]">{t(`${I18N_PREFIX}.back`)}</button>
      </div>

      {/* ICR + components */}
      {icr && (
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
          <div className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-3">
            <div className="font-mono text-[28px] tabular-nums text-[var(--accent)] leading-none">{icr.icr}</div>
            <div className="font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)] mt-1">{t(`${I18N_PREFIX}.icr_rank`, { rank: icr.rank })}</div>
          </div>
          {[
            { label: t(`${I18N_PREFIX}.amplitud`), v: icr.amplitud, sub: t(`${I18N_PREFIX}.sub_pillars`, { n: icr.covered_pillars }) },
            { label: t(`${I18N_PREFIX}.vigencia`), v: icr.vigencia, sub: t(`${I18N_PREFIX}.sub_inforce`, { n: icr.inforce_pillars }) },
            { label: t(`${I18N_PREFIX}.actualidad`), v: icr.actualidad, sub: t(`${I18N_PREFIX}.sub_recent`, { n: icr.recent_pillars }) },
          ].map((c) => (
            <div key={c.label} className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-3">
              <div className="flex items-baseline justify-between mb-1.5">
                <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)]">{c.label}</span>
                <span className="font-mono text-[12px] text-[var(--ink)] tabular-nums">{c.v}</span>
              </div>
              <HBar value={c.v} />
              <div className="font-mono text-[9px] text-[var(--ink-3)] mt-1">{c.sub}</div>
            </div>
          ))}
        </div>
      )}

      <div className="grid lg:grid-cols-3 gap-5 mb-5">
        {/* timeline */}
        <div className="lg:col-span-2 bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-4">
          <div className="font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)] mb-2">{t(`${I18N_PREFIX}.instruments_by_year`)}</div>
          {timeline.length ? <YearBars data={timeline} height={84} /> : <div className="text-[var(--ink-3)] text-xs">—</div>}
        </div>
        {/* gaps */}
        <div className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-4">
          <div className="font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)] mb-2">{t(`${I18N_PREFIX}.gaps_heading`)}</div>
          {icr && icr.gaps.length ? (
            <div className="flex flex-wrap gap-1.5">
              {icr.gaps.map((g) => (
                <span key={g} className="font-mono text-[10px] px-2 py-1 rounded-[2px] bg-[var(--bg)] border border-[var(--hairline)] text-[var(--warn)]">
                  {paramAbbrev(g, lang)}
                </span>
              ))}
            </div>
          ) : <div className="text-[var(--accent)] text-xs">{t(`${I18N_PREFIX}.full_coverage`)}</div>}
        </div>
      </div>

      {/* per-pillar cards */}
      {!cells && <div className="text-[var(--ink-3)] text-sm">{t(`${I18N_PREFIX}.loading`)}</div>}
      {cells && cells.length === 0 && <p className="text-[var(--ink-2)] text-sm">{t(`${I18N_PREFIX}.no_instruments`)}</p>}
      {cells && cells.length > 0 && (
        <div className="grid md:grid-cols-2 gap-4">
          {[...cells].sort((a, b) => b.instrument_count - a.instrument_count).map((cell) => {
            const refs = externalReferences(cell.pillar, cell.iso3);
            return (
              <div key={cell.pillar} className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-4">
                <div className="flex items-center justify-between gap-2 mb-2">
                  <a href={`/atlas?country=${cell.iso3}&parameter=${cell.pillar}`} className="text-[14px] text-[var(--ink)] hover:text-[var(--accent)]">
                    {paramName(cell.pillar, lang)} <span className="font-mono text-[10px] text-[var(--ink-3)]">· {cell.instrument_count}</span>
                  </a>
                  <StatusDot status={cell.framework_status} withLabel />
                </div>
                <ul>
                  {cell.instruments.slice(0, 5).map((i) => {
                    const year = i.enacted ? String(i.enacted).match(/\b(19|20)\d{2}\b/)?.[0] : null;
                    return (
                      <li key={i.id} className="py-1.5 border-b border-[var(--hairline)]/60 last:border-0">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <span className="text-[13px] text-[var(--ink)]">{i.title}</span>
                            {i.synthetic && <span className="ml-2 font-mono text-[9px] uppercase tracking-wider text-[var(--warn)]">{t(`${I18N_PREFIX}.unverified`)}</span>}
                            <span className="ml-2 font-mono text-[9px] uppercase tracking-wider text-[var(--ink-3)]">{TYPE_SUFFIX[i.type] ? t(`${I18N_PREFIX}.${TYPE_SUFFIX[i.type]}`) : i.type}{year ? ` · ${year}` : ""}</span>
                          </div>
                          {i.url && <a href={i.url} target="_blank" rel="noreferrer" className="shrink-0 font-mono text-[9px] uppercase tracking-wider text-[var(--accent)] hover:text-[var(--accent-2)]">{t(`${I18N_PREFIX}.source_link`)}</a>}
                        </div>
                      </li>
                    );
                  })}
                </ul>
                {cell.instrument_count > 5 && (
                  <a href={`/atlas?country=${cell.iso3}&parameter=${cell.pillar}`} className="mt-2 inline-block font-mono text-[10px] uppercase tracking-wider text-[var(--accent)] hover:text-[var(--accent-2)]">
                    {t(`${I18N_PREFIX}.view_all`, { count: cell.instrument_count })}
                  </a>
                )}
                {refs.length > 0 && (
                  <div className="mt-2 pt-2 border-t border-[var(--hairline)]/60 flex flex-wrap gap-1.5">
                    {refs.map((r) => (
                      <a key={r.key} href={r.url} target="_blank" rel="noreferrer" title={r.note}
                        className="font-mono text-[9px] uppercase tracking-wider text-[var(--ink-3)] hover:text-[var(--accent)]">{r.name} ↗</a>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

function Tile({ label, value, tone }: { label: string; value: number; tone?: "accent" | "warn" }) {
  const color = tone === "accent" ? "var(--accent)" : tone === "warn" ? "var(--warn)" : "var(--ink)";
  return (
    <div className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] px-3 py-2">
      <div className="font-mono text-[22px] tabular-nums" style={{ color }}>{value}</div>
      <div className="font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)]">{label}</div>
    </div>
  );
}
