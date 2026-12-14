/**
 * /investigacion/biblioteca — Academic evidence library for Futuros score levers.
 *
 * Country × eje papers synthesize peer-reviewed literature into actionable
 * interventions that could move composite scores. Content is hand-authored
 * under public/investigacion/ (not bake output).
 */
import { useEffect, useMemo, useState } from "react";
import { TopNav } from "@/components/TopNav";
import { useLang, useT } from "@/i18n/I18nProvider";
import { COUNTRIES_ALPHA } from "@/data/geographies";
import { PARAMETERS } from "@/data/parameters";
import { countryName, paramAbbrev, paramName } from "@/lib/localize-geo";

interface PaperIndexEntry {
  id: string;
  slug: string;
  iso3: string;
  eje: string;
  title_es: string;
  title_en: string;
  title_pt: string;
  abstract_es: string;
  abstract_en: string;
  n_citations: number;
  n_levers: number;
  n_doi?: number;
  body_len?: number;
  max_evidence_grade?: "A" | "B" | "C" | null;
  best_transfer?: "local" | "latam_peer" | "global_transfer" | "assumption" | null;
  lever_grades?: string[];
  generated_at?: string;
  path: string;
}

interface PaperIndex {
  generated_at?: string;
  count?: number;
  papers?: PaperIndexEntry[];
  stats?: {
    min_body_len?: number;
    max_body_len?: number;
    total_dois?: number;
    transfer_local?: number;
    transfer_latam?: number;
    transfer_global?: number;
    grade_A?: number;
  };
}

interface CoverageCell {
  slug: string;
  n_levers: number;
  body_len: number;
  max_evidence_grade?: string | null;
  best_transfer?: string | null;
  n_doi?: number;
}

type CoverageMap = Record<string, Record<string, CoverageCell>>;

interface Citation {
  key: string;
  title: string;
  authors: string;
  year: number;
  venue: string;
  doi?: string | null;
  url?: string | null;
  relevance_es?: string;
  verify?: string;
  evidence_grade?: "A" | "B" | "C" | string | null;
  evidence_transfer?: "local" | "latam_peer" | "global_transfer" | "assumption" | string | null;
}

interface Lever {
  name_es: string;
  evidence_grade: "A" | "B" | "C";
  expected_score_delta_pts?: number | null;
  horizon_years?: number | null;
  mechanism_es: string;
  caveats_es: string;
  citation_keys?: string[];
}

interface PaperFull extends PaperIndexEntry {
  body_es: string;
  body_en?: string;
  citations: Citation[];
  levers: Lever[];
  score_context?: {
    latest_score?: number | null;
    year?: number | null;
    binding_constraints?: string[];
  };
  pilot_hooks?: string[];
  method?: string;
}

function titleFor(p: PaperIndexEntry, lang: string): string {
  if (lang === "en") return p.title_en;
  if (lang === "pt") return p.title_pt;
  return p.title_es;
}

function abstractFor(p: PaperIndexEntry, lang: string): string {
  if (lang === "en") return p.abstract_en || p.abstract_es;
  return p.abstract_es;
}

export function InvestigacionPage() {
  const t = useT();
  const { lang } = useLang();
  const [index, setIndex] = useState<PaperIndex | null>(null);
  const [coverageMap, setCoverageMap] = useState<CoverageMap | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isoFilter, setIsoFilter] = useState<string>("ALL");
  const [ejeFilter, setEjeFilter] = useState<string>("ALL");
  const [gradeFilter, setGradeFilter] = useState<string>("ALL");
  const [transferFilter, setTransferFilter] = useState<string>("ALL");
  const [sortMode, setSortMode] = useState<string>("transfer");
  const [query, setQuery] = useState("");
  const [activeSlug, setActiveSlug] = useState<string | null>(null);
  const [activePaper, setActivePaper] = useState<PaperFull | null>(null);
  const [paperLoading, setPaperLoading] = useState(false);
  const [page, setPage] = useState(0);
  const PAGE_SIZE = 40;

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      fetch("/investigacion/index.json").then((r) => {
        if (!r.ok) throw new Error(`index ${r.status}`);
        return r.json() as Promise<PaperIndex>;
      }),
      fetch("/investigacion/coverage.json").then((r) => (r.ok ? r.json() : null)),
    ])
      .then(([idx, cov]) => {
        if (cancelled) return;
        setIndex(idx);
        if (cov && typeof cov === "object") {
          const { generated_at: _g, ...rest } = cov as CoverageMap & { generated_at?: string };
          setCoverageMap(rest);
        }
      })
      .catch((e: Error) => {
        if (!cancelled) setLoadError(e.message);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!activeSlug) {
      setActivePaper(null);
      return;
    }
    let cancelled = false;
    setPaperLoading(true);
    fetch(`/investigacion/papers/${activeSlug}.json`)
      .then((r) => {
        if (!r.ok) throw new Error(`paper ${r.status}`);
        return r.json();
      })
      .then((data: PaperFull) => {
        if (!cancelled) {
          setActivePaper(data);
          setPaperLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setActivePaper(null);
          setPaperLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [activeSlug]);

  const papers = index?.papers ?? [];

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return papers
      .filter((p) => {
        if (isoFilter !== "ALL" && p.iso3 !== isoFilter) return false;
        if (ejeFilter !== "ALL" && p.eje !== ejeFilter) return false;
        if (gradeFilter !== "ALL") {
          const g = p.max_evidence_grade;
          if (gradeFilter === "NONE") {
            if (g) return false;
          } else if (g !== gradeFilter) {
            return false;
          }
        }
        if (transferFilter !== "ALL") {
          if ((p.best_transfer || "") !== transferFilter) return false;
        }
        if (!q) return true;
        const hay = `${p.title_es} ${p.title_en} ${p.abstract_es} ${p.iso3} ${p.eje}`.toLowerCase();
        return hay.includes(q);
      })
      .sort((a, b) => {
        if (sortMode === "body") return (b.body_len ?? 0) - (a.body_len ?? 0) || a.iso3.localeCompare(b.iso3);
        if (sortMode === "doi") return (b.n_doi ?? 0) - (a.n_doi ?? 0) || a.iso3.localeCompare(b.iso3);
        if (sortMode === "grade") {
          const rank = (g?: string | null) => (g === "A" ? 3 : g === "B" ? 2 : g === "C" ? 1 : 0);
          return rank(b.max_evidence_grade) - rank(a.max_evidence_grade) || a.iso3.localeCompare(b.iso3);
        }
        if (sortMode === "transfer") {
          const rank = (t?: string | null) =>
            t === "local" ? 3 : t === "latam_peer" ? 2 : t === "global_transfer" ? 1 : 0;
          return rank(b.best_transfer) - rank(a.best_transfer) || a.iso3.localeCompare(b.iso3);
        }
        return a.iso3.localeCompare(b.iso3) || a.eje.localeCompare(b.eje);
      });
  }, [papers, isoFilter, ejeFilter, gradeFilter, transferFilter, sortMode, query]);

  // Reset page when filters change.
  useEffect(() => {
    setPage(0);
  }, [isoFilter, ejeFilter, gradeFilter, transferFilter, sortMode, query]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const pageItems = filtered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);

  const byCountry = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of papers) m.set(p.iso3, (m.get(p.iso3) ?? 0) + 1);
    return m;
  }, [papers]);

  const coverage = useMemo(() => {
    const set = new Set(papers.map((p) => `${p.iso3}::${p.eje}`));
    return {
      cells: set.size,
      target: COUNTRIES_ALPHA.length * PARAMETERS.length,
    };
  }, [papers]);

  const cellLookup = useMemo(() => {
    const m = new Map<string, CoverageCell>();
    if (coverageMap) {
      for (const [iso, ejes] of Object.entries(coverageMap)) {
        for (const [eje, cell] of Object.entries(ejes)) {
          m.set(`${iso}::${eje}`, cell);
        }
      }
    } else {
      for (const p of papers) {
        m.set(`${p.iso3}::${p.eje}`, {
          slug: p.slug,
          n_levers: p.n_levers,
          body_len: 0,
        });
      }
    }
    return m;
  }, [coverageMap, papers]);

  function openMatrixCell(iso3: string, eje: string, cell: CoverageCell | undefined) {
    setIsoFilter(iso3);
    setEjeFilter(eje);
    setActiveSlug(cell?.slug ?? null);
    setPage(0);
  }

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--ink)]">
      <TopNav crumb={t("nav.investigacion_biblioteca")} />
      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-10">
        <header className="mb-8 border-b border-[var(--hairline)] pb-6">
          <div className="kicker text-[var(--ink-3)] mb-2">{t("investigacion.eyebrow")}</div>
          <h1 className="font-display text-3xl sm:text-4xl tracking-tight text-[var(--ink)] mb-3">
            {t("investigacion.title")}
          </h1>
          <p className="text-[15px] leading-relaxed text-[var(--ink-2)] max-w-3xl">
            {t("investigacion.lead")}
          </p>
          <p className="mt-3 text-[13px] leading-snug text-[var(--ink-3)] max-w-3xl border-l-2 border-[var(--hairline)] pl-3">
            {t("investigacion.honesty")}
          </p>
          <div className="mt-4 flex flex-wrap gap-4 font-mono text-[11px] tracking-[0.14em] uppercase text-[var(--ink-3)]">
            <span>
              {t("investigacion.stat.papers").replace("{n}", String(index?.count ?? papers.length))}
            </span>
            <span>
              {t("investigacion.stat.countries").replace("{n}", String(byCountry.size))}
            </span>
            <span>
              {t("investigacion.stat.coverage")
                .replace("{n}", String(coverage.cells))
                .replace("{t}", String(coverage.target))}
            </span>
            {index?.stats?.min_body_len != null && (
              <span>
                {t("investigacion.stat.min_body").replace("{n}", String(index.stats.min_body_len))}
              </span>
            )}
            {index?.stats?.total_dois != null && (
              <span>
                {t("investigacion.stat.dois").replace("{n}", String(index.stats.total_dois))}
              </span>
            )}
            {index?.stats?.transfer_local != null && (
              <span>
                {t("investigacion.stat.transfer")
                  .replace("{l}", String(index.stats.transfer_local))
                  .replace("{p}", String(index.stats.transfer_latam ?? 0))
                  .replace("{g}", String(index.stats.transfer_global ?? 0))}
              </span>
            )}
            {index?.generated_at && (
              <span>
                {t("investigacion.stat.updated").replace("{d}", index.generated_at.slice(0, 10))}
              </span>
            )}
            <a
              href="/investigacion/local-transfer-board.csv"
              className="underline decoration-[var(--hairline)] underline-offset-2 hover:text-[var(--ink)]"
              download
            >
              {t("investigacion.board.local_csv")}
            </a>
          </div>
        </header>

        <section className="mb-8">
          <div className="kicker text-[var(--ink-3)] mb-2">{t("investigacion.matrix.label")}</div>
          <div className="overflow-x-auto -mx-4 px-4 sm:-mx-6 sm:px-6" style={{ WebkitOverflowScrolling: "touch" }}>
            <table className="border-collapse text-[10px] font-mono">
              <thead>
                <tr>
                  <th className="sticky left-0 bg-[var(--bg)] z-10 pr-2 py-1" />
                  {PARAMETERS.map((p) => (
                    <th
                      key={p.slug}
                      className="px-0.5 py-1 font-normal tracking-[0.08em] uppercase text-[var(--ink-3)] text-center align-bottom max-w-[2.5rem] leading-tight"
                      title={paramName(p.slug, lang)}
                    >
                      {paramAbbrev(p.slug, lang).slice(0, 4)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {COUNTRIES_ALPHA.map((c) => (
                  <tr key={c.iso3}>
                    <td
                      className="sticky left-0 bg-[var(--bg)] z-10 pr-2 py-0.5 whitespace-nowrap text-[10px] tracking-[0.12em] uppercase text-[var(--ink-3)]"
                      title={countryName(c.iso3, lang)}
                    >
                      {c.iso3}
                    </td>
                    {PARAMETERS.map((p) => {
                      const cell = cellLookup.get(`${c.iso3}::${p.slug}`);
                      const active = activeSlug === cell?.slug;
                      const transferTone =
                        cell?.best_transfer === "local"
                          ? active
                            ? "bg-[var(--accent)] text-[var(--bg)]"
                            : "bg-[var(--accent)]/55 hover:bg-[var(--accent)]/75 text-[var(--ink)]"
                          : cell?.best_transfer === "latam_peer"
                            ? active
                              ? "bg-[var(--accent)] text-[var(--bg)]"
                              : "bg-[var(--accent)]/30 hover:bg-[var(--accent)]/50 text-[var(--ink-2)]"
                            : cell
                              ? active
                                ? "bg-[var(--accent)] text-[var(--bg)]"
                                : "bg-[var(--accent)]/15 hover:bg-[var(--accent)]/35 text-[var(--ink-3)]"
                              : "border border-dashed border-[var(--hairline)] opacity-30 hover:opacity-50";
                      return (
                        <td key={p.slug} className="p-0.5">
                          <button
                            type="button"
                            onClick={() => openMatrixCell(c.iso3, p.slug, cell)}
                            className={`w-6 h-5 rounded-[1px] flex items-center justify-center transition-colors ${transferTone}`}
                            title={
                              cell
                                ? `${countryName(c.iso3, lang)} · ${paramName(p.slug, lang)} · ${cell.n_levers} ${t("investigacion.levers_short")} · ${cell.body_len.toLocaleString(lang)} chars${cell.max_evidence_grade ? ` · ${t("investigacion.grade")} ${cell.max_evidence_grade}` : ""}${cell.best_transfer ? ` · ${cell.best_transfer}` : ""}${cell.n_doi != null ? ` · ${cell.n_doi} DOI` : ""}`
                                : `${countryName(c.iso3, lang)} · ${paramName(p.slug, lang)} · ${t("investigacion.empty")}`
                            }
                            aria-label={`${c.iso3} · ${paramName(p.slug, lang)}`}
                          >
                            {cell ? "●" : ""}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-2 flex flex-wrap gap-3 font-mono text-[10px] tracking-[0.12em] uppercase text-[var(--ink-3)]">
            <span>{t("investigacion.matrix.legend")}</span>
            <span className="inline-flex items-center gap-1">
              <span className="inline-block w-3 h-3 bg-[var(--accent)]/55" /> {t("investigacion.transfer.local")}
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="inline-block w-3 h-3 bg-[var(--accent)]/30" /> {t("investigacion.transfer.latam")}
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="inline-block w-3 h-3 bg-[var(--accent)]/15" /> {t("investigacion.transfer.global")}
            </span>
          </div>
        </section>

        {loadError && (
          <p className="text-[var(--accent)] font-mono text-sm mb-6">
            {t("investigacion.error")}: {loadError}
          </p>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] gap-8">
          <section>
            <div className="flex flex-col gap-3 mb-4">
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t("investigacion.search")}
                className="w-full bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] px-3 py-2 text-[14px] text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:outline-none focus:border-[var(--accent)]"
              />
              <div className="flex flex-wrap gap-2">
                <select
                  value={isoFilter}
                  onChange={(e) => setIsoFilter(e.target.value)}
                  className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] px-2 py-1.5 font-mono text-[11px] uppercase tracking-wider text-[var(--ink-2)]"
                  aria-label={t("investigacion.filter.country")}
                >
                  <option value="ALL">{t("investigacion.filter.all_countries")}</option>
                  {COUNTRIES_ALPHA.map((c) => (
                    <option key={c.iso3} value={c.iso3}>
                      {countryName(c.iso3, lang)} ({c.iso3})
                    </option>
                  ))}
                </select>
                <select
                  value={ejeFilter}
                  onChange={(e) => setEjeFilter(e.target.value)}
                  className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] px-2 py-1.5 font-mono text-[11px] uppercase tracking-wider text-[var(--ink-2)]"
                  aria-label={t("investigacion.filter.eje")}
                >
                  <option value="ALL">{t("investigacion.filter.all_ejes")}</option>
                  {PARAMETERS.map((p) => (
                    <option key={p.slug} value={p.slug}>
                      {paramName(p.slug, lang)}
                    </option>
                  ))}
                </select>
                <select
                  value={gradeFilter}
                  onChange={(e) => setGradeFilter(e.target.value)}
                  className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] px-2 py-1.5 font-mono text-[11px] uppercase tracking-wider text-[var(--ink-2)]"
                  aria-label={t("investigacion.filter.grade")}
                >
                  <option value="ALL">{t("investigacion.filter.all_grades")}</option>
                  <option value="A">A</option>
                  <option value="B">B</option>
                  <option value="C">C</option>
                  <option value="NONE">{t("investigacion.filter.no_grade")}</option>
                </select>
                <select
                  value={transferFilter}
                  onChange={(e) => setTransferFilter(e.target.value)}
                  className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] px-2 py-1.5 font-mono text-[11px] uppercase tracking-wider text-[var(--ink-2)]"
                  aria-label={t("investigacion.filter.transfer")}
                >
                  <option value="ALL">{t("investigacion.filter.all_transfers")}</option>
                  <option value="local">{t("investigacion.transfer.local")}</option>
                  <option value="latam_peer">{t("investigacion.transfer.latam")}</option>
                  <option value="global_transfer">{t("investigacion.transfer.global")}</option>
                </select>
                <select
                  value={sortMode}
                  onChange={(e) => setSortMode(e.target.value)}
                  className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] px-2 py-1.5 font-mono text-[11px] uppercase tracking-wider text-[var(--ink-2)]"
                  aria-label={t("investigacion.filter.sort")}
                >
                  <option value="country">{t("investigacion.sort.country")}</option>
                  <option value="grade">{t("investigacion.sort.grade")}</option>
                  <option value="transfer">{t("investigacion.sort.transfer")}</option>
                  <option value="doi">{t("investigacion.sort.doi")}</option>
                  <option value="body">{t("investigacion.sort.body")}</option>
                </select>
              </div>
            </div>

            <ul className="flex flex-col gap-2">
              {filtered.length === 0 && (
                <li className="text-[var(--ink-3)] text-sm py-6">{t("investigacion.empty")}</li>
              )}
              {pageItems.map((p) => {
                const active = activeSlug === p.slug;
                return (
                  <li key={p.id}>
                    <button
                      type="button"
                      onClick={() => setActiveSlug(p.slug)}
                      className={`w-full text-left border rounded-[2px] px-3 py-2.5 transition-colors ${
                        active
                          ? "border-[var(--accent)] bg-[var(--paper-2)]"
                          : "border-[var(--hairline)] hover:border-[var(--accent)] hover:bg-[var(--paper)]"
                      }`}
                    >
                      <div className="flex items-baseline justify-between gap-2 mb-1">
                        <span className="font-mono text-[10px] tracking-[0.16em] uppercase text-[var(--ink-3)]">
                          {p.iso3} · {paramName(p.eje, lang) || p.eje}
                        </span>
                        <span className="font-mono text-[10px] text-[var(--ink-3)] shrink-0">
                          {p.n_citations} cit · {p.n_levers} {t("investigacion.levers_short")}
                          {p.max_evidence_grade ? ` · ${t("investigacion.grade")} ${p.max_evidence_grade}` : ""}
                          {p.best_transfer ? ` · ${t(`investigacion.transfer.${p.best_transfer === "latam_peer" ? "latam" : p.best_transfer === "global_transfer" ? "global" : "local"}`)}` : ""}
                          {p.n_doi != null ? ` · ${p.n_doi} DOI` : ""}
                          {p.body_len != null ? ` · ${(p.body_len / 1000).toFixed(1)}k` : ""}
                        </span>
                      </div>
                      <div className={`text-[14px] leading-snug ${active ? "text-[var(--accent)]" : "text-[var(--ink)]"}`}>
                        {titleFor(p, lang)}
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
            {filtered.length > PAGE_SIZE && (
              <div className="mt-4 flex items-center justify-between gap-3 font-mono text-[11px] tracking-[0.14em] uppercase text-[var(--ink-3)]">
                <button
                  type="button"
                  disabled={page === 0}
                  onClick={() => setPage((p) => Math.max(0, p - 1))}
                  className="disabled:opacity-30 hover:text-[var(--accent)]"
                >
                  ← {t("investigacion.page.prev")}
                </button>
                <span>
                  {t("investigacion.page.status")
                    .replace("{p}", String(page + 1))
                    .replace("{n}", String(pageCount))
                    .replace("{t}", String(filtered.length))}
                </span>
                <button
                  type="button"
                  disabled={page >= pageCount - 1}
                  onClick={() => setPage((p) => Math.min(pageCount - 1, p + 1))}
                  className="disabled:opacity-30 hover:text-[var(--accent)]"
                >
                  {t("investigacion.page.next")} →
                </button>
              </div>
            )}
          </section>

          <section className="min-h-[420px] border border-[var(--hairline)] rounded-[2px] bg-[var(--paper)] p-4 sm:p-6">
            {!activeSlug && (
              <div className="text-[var(--ink-3)] text-sm leading-relaxed">
                <p className="mb-3">{t("investigacion.detail.hint")}</p>
                <p className="font-mono text-[11px] tracking-wide uppercase">
                  {t("investigacion.detail.method")}
                </p>
              </div>
            )}
            {activeSlug && paperLoading && (
              <p className="font-mono text-[12px] text-[var(--ink-3)]">{t("investigacion.loading")}</p>
            )}
            {activePaper && !paperLoading && (
              <article>
                <div className="kicker text-[var(--ink-3)] mb-2">
                  {activePaper.iso3} · {activePaper.eje}
                  {activePaper.score_context?.latest_score != null && (
                    <> · {t("investigacion.score").replace("{n}", String(activePaper.score_context.latest_score))}</>
                  )}
                </div>
                <h2 className="text-xl sm:text-2xl tracking-tight text-[var(--ink)] mb-3">
                  {titleFor(activePaper, lang)}
                </h2>
                <p className="text-[14px] leading-relaxed text-[var(--ink-2)] mb-5">
                  {abstractFor(activePaper, lang)}
                </p>

                {activePaper.score_context?.binding_constraints?.length ? (
                  <div className="mb-5">
                    <div className="kicker text-[var(--ink-3)] mb-2">{t("investigacion.constraints")}</div>
                    <ul className="list-disc pl-5 text-[13px] text-[var(--ink-2)] space-y-1">
                      {activePaper.score_context.binding_constraints.map((c) => (
                        <li key={c}>{c}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                <div className="mb-6">
                  <div className="kicker text-[var(--ink-3)] mb-2">{t("investigacion.levers")}</div>
                  <div className="flex flex-col gap-2">
                    {[...activePaper.levers]
                      .sort((a, b) => {
                        const rank = (g?: string) => (g === "A" ? 3 : g === "B" ? 2 : g === "C" ? 1 : 0);
                        return rank(b.evidence_grade) - rank(a.evidence_grade);
                      })
                      .map((L) => (
                      <div key={L.name_es} className="border border-[var(--hairline)] rounded-[2px] px-3 py-2">
                        <div className="flex items-baseline justify-between gap-2 mb-1">
                          <span className="text-[14px] text-[var(--ink)]">{L.name_es}</span>
                          <span className="font-mono text-[10px] tracking-wider uppercase text-[var(--accent)]">
                            {t("investigacion.grade")} {L.evidence_grade}
                            {L.expected_score_delta_pts != null && (
                              <> · +{L.expected_score_delta_pts} pts</>
                            )}
                          </span>
                        </div>
                        <p className="text-[12px] text-[var(--ink-2)] leading-relaxed mb-1">{L.mechanism_es}</p>
                        <p className="text-[11px] text-[var(--ink-3)] leading-relaxed">{L.caveats_es}</p>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="mb-6 prose-investigacion text-[13px] leading-relaxed text-[var(--ink-2)] whitespace-pre-wrap">
                  {activePaper.body_es}
                </div>

                <div className="mb-4">
                  <div className="kicker text-[var(--ink-3)] mb-2">{t("investigacion.citations")}</div>
                  <ol className="list-decimal pl-5 space-y-2 text-[12px] text-[var(--ink-2)]">
                    {[...activePaper.citations]
                      .sort((a, b) => {
                        const rank = (x?: string | null) =>
                          x === "local" ? 3 : x === "latam_peer" ? 2 : x === "global_transfer" ? 1 : 0;
                        return rank(b.evidence_transfer) - rank(a.evidence_transfer);
                      })
                      .map((c) => (
                      <li key={c.key} id={c.key}>
                        <span className="text-[var(--ink)]">
                          {c.authors} ({c.year}). {c.title}. <em>{c.venue}</em>.
                        </span>
                        {c.doi && (
                          <>
                            {" "}
                            <a
                              href={`https://doi.org/${c.doi}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-[var(--accent)] hover:underline font-mono text-[10px]"
                            >
                              doi:{c.doi}
                            </a>
                          </>
                        )}
                        {c.evidence_grade && (
                          <span className="ml-1 font-mono text-[10px] text-[var(--ink-3)]">
                            [{t("investigacion.grade")} {c.evidence_grade}]
                          </span>
                        )}
                        {c.evidence_transfer && (
                          <span className="ml-1 font-mono text-[10px] text-[var(--ink-3)]">
                            [
                            {c.evidence_transfer === "latam_peer"
                              ? t("investigacion.transfer.latam")
                              : c.evidence_transfer === "global_transfer"
                                ? t("investigacion.transfer.global")
                                : c.evidence_transfer === "local"
                                  ? t("investigacion.transfer.local")
                                  : c.evidence_transfer}
                            ]
                          </span>
                        )}
                        {c.verify && c.verify !== "ok" && (
                          <span className="ml-1 font-mono text-[10px] text-[var(--ink-3)]">[{c.verify}]</span>
                        )}
                        {c.relevance_es && (
                          <div className="text-[11px] text-[var(--ink-3)] mt-0.5">{c.relevance_es}</div>
                        )}
                      </li>
                    ))}
                  </ol>
                </div>

                {activePaper.pilot_hooks?.length ? (
                  <div className="mb-4">
                    <div className="kicker text-[var(--ink-3)] mb-2">{t("investigacion.pilots")}</div>
                    <ul className="list-disc pl-5 text-[12px] text-[var(--ink-2)] space-y-1">
                      {activePaper.pilot_hooks.map((h) => (
                        <li key={h}>{h}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                <div className="pt-3 border-t border-[var(--hairline)] flex flex-wrap gap-3 font-mono text-[10px] tracking-[0.14em] uppercase text-[var(--ink-3)]">
                  <a
                    href={`/atlas?country=${activePaper.iso3}&parameter=${activePaper.eje}`}
                    className="hover:text-[var(--accent)]"
                  >
                    {t("investigacion.open_atlas")}
                  </a>
                  <span>{activePaper.method}</span>
                </div>
              </article>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}
