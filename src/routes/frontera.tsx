import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { TopNav } from "@/components/TopNav";
import { EmptyState } from "@/components/ui/EmptyState";
import { ScrollableX } from "@/components/ui/ScrollableX";
import { useCitations } from "@/components/citations/CitationDrawer";
import {
  AbsenceCard,
  FrontierValue,
  IndicatorBlock,
  StateChip,
  StateLegend,
  StateMark,
  stateOf,
} from "@/components/frontier/FrontierPieces";
import { useLang, useT, type Lang } from "@/i18n/I18nProvider";
import { countryName, pickSuffixed } from "@/lib/localize-geo";
import {
  absenceFindings,
  corpusTotals,
  firstFile,
  sourceUrlMap,
  FRONTIER_LOCALE,
  type FrontierCorpus,
  type FrontierCountryFile,
  type FrontierIndex,
  type FrontierIndicator,
} from "@/lib/frontier";

/**
 * /frontera — the regional frontier-technology surface.
 *
 * Ten domains (AI and compute, semiconductors, nuclear, biotech, quantum,
 * space, patents, research and talent, energy and data centres, industry) read
 * straight out of `public/data/frontier-indicators/`, which
 * `scripts/bake-frontier-indicators.ts` fills from parameter-cache. Every figure
 * on this page came out of a payload somebody fetched, and carries the citation
 * the ingest wrote beside it.
 *
 * What this page is FOR, and why it looks the way it does: the corpus's most
 * quotable content is not its biggest numbers, it is its zeros. Nobody in the
 * region hosts a frontier AI data centre; no country hosts a named quantum
 * computer; three countries run power reactors. Those are answers the sources
 * gave, not gaps in the harvest, and a design that greys them out next to the
 * genuinely unmeasured cells would destroy the finding. So the three states get
 * three textures (fill / wash / hatch), the absence board leads the page, and
 * an unmeasured cell is never drawn as a zero anywhere.
 *
 * It does NOT re-implement `/soberania-computo`: the compute-hosting index (ISC)
 * lives there and is linked, never rebuilt.
 *
 * Loading is two-stage on purpose. `_index.json` (~35 KB gzipped) paints the
 * page — coverage, ranking, domains, retired ledger, sources. The 25 country
 * files then stream in behind it, in chunks, and the per-indicator distributions
 * fill as they land. A country whose file has not arrived is simply absent from
 * a strip; it is never drawn as a zero.
 */

const INDEX_URL = "/data/frontier-indicators/_index.json";
const CHUNK = 6;

/**
 * The bake's verdicts on the previous corpus. `kept` is a real verdict and must
 * not read as a retirement: `renewable_mw` survived (its one fabricated cell was
 * turned back into an absence), so it is neither struck through nor red.
 */
const VERDICT_KEY: Record<string, string> = {
  retired: "routes-frontera.verdict_retired",
  replaced: "routes-frontera.verdict_replaced",
  kept: "routes-frontera.verdict_kept",
  "retired-pending-licence": "routes-frontera.verdict_retired_licence",
};

function verdictColor(verdict: string): string {
  if (verdict === "kept") return "var(--good)";
  if (verdict === "replaced") return "var(--warn)";
  return "var(--bad)";
}

export function FronteraPage() {
  const t = useT();
  const { lang } = useLang();
  const { registerCitations } = useCitations();

  const [index, setIndex] = useState<FrontierIndex | null>(null);
  const [failed, setFailed] = useState(false);
  const [corpus, setCorpus] = useState<FrontierCorpus>(() => new Map());
  const [mode, setMode] = useState<"domain" | "country">("domain");
  const [domainId, setDomainId] = useState<string>("ai-compute");
  const [iso, setIso] = useState<string>("BRA");

  const register = useRef(registerCitations);
  register.current = registerCitations;

  useEffect(() => {
    let cancelled = false;
    fetch(INDEX_URL)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: FrontierIndex) => {
        if (cancelled) return;
        register.current(d.regional?.citations ?? []);
        setIndex(d);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Stage two: stream the 25 country files in behind the index. Chunked so the
  // page re-renders a handful of times rather than 25.
  useEffect(() => {
    if (!index) return;
    let cancelled = false;
    const isos = index.countries_by_sourced_values_desc.map((c) => c.iso3);

    (async () => {
      for (let i = 0; i < isos.length; i += CHUNK) {
        if (cancelled) return;
        const slice = isos.slice(i, i + CHUNK);
        const files = await Promise.all(
          slice.map((code) =>
            fetch(`/data/frontier-indicators/${code}.json`)
              .then((r) => (r.ok ? (r.json() as Promise<FrontierCountryFile>) : null))
              // A file that fails to load is a file that failed to load. It
              // contributes nothing — never an empty country, never a zero.
              .catch(() => null),
          ),
        );
        if (cancelled) return;
        const good = files.filter((f): f is FrontierCountryFile => !!f?.indicators);
        good.forEach((f) => register.current(f.citations ?? []));
        setCorpus((prev) => {
          const next = new Map(prev);
          good.forEach((f) => next.set(f.iso3, f));
          return next;
        });
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [index]);

  const totals = useMemo(() => (index ? corpusTotals(index) : null), [index]);
  const srcUrls = useMemo(
    () => (index ? sourceUrlMap(index, corpus) : new Map<string, string>()),
    [index, corpus],
  );
  const absences = useMemo(
    () => absenceFindings(corpus, lang, countryName).slice(0, 8),
    [corpus, lang],
  );

  const domain = index?.domains.find((d) => d.id === domainId) ?? null;

  // Indicator identity, order and domain membership come from the corpus
  // itself, never from a hand-maintained list in the UI: an indicator the bake
  // adds or retires appears or disappears here on its own.
  const sampleById = useMemo(() => {
    const m = new Map<string, FrontierIndicator>();
    const rows = firstFile(corpus)?.indicators ?? index?.regional.indicators ?? [];
    rows.forEach((i) => m.set(i.id, i));
    return m;
  }, [corpus, index]);

  const domainIndicatorIds = useMemo(
    () => [...sampleById.values()].filter((i) => i.domain === domainId).map((i) => i.id),
    [sampleById, domainId],
  );

  const countryOptions = useMemo(() => {
    if (!index) return [];
    return index.countries_by_sourced_values_desc
      .map((c) => ({ iso3: c.iso3, name: countryName(c.iso3, lang) || c.iso3 }))
      .sort((a, b) => a.name.localeCompare(b.name, FRONTIER_LOCALE[lang]));
  }, [index, lang]);

  const openDomain = useCallback((id: string) => {
    setMode("domain");
    setDomainId(id);
    document.getElementById("dominios")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

  const openCountry = useCallback((code: string) => {
    setIso(code);
    setMode("country");
  }, []);

  return (
    <>
      <TopNav crumb={t("nav.frontera")} />
      <main className="w-full max-w-[1100px] mx-auto px-5 sm:px-6 py-6 sm:py-8 pb-24 md:pb-12 min-w-0 overflow-x-clip">
        <nav className="kicker mb-5 flex items-baseline gap-2">
          <Link to="/atlas" className="text-[var(--ink-3)] hover:text-[var(--ink)]">
            {t("routes-frontera.breadcrumb_atlas")}
          </Link>
          <span className="text-[var(--ink-3)]">/</span>
          <span className="text-[var(--ink-2)]">{t("routes-frontera.breadcrumb_self")}</span>
        </nav>

        <header className="mb-6">
          <div className="kicker text-[var(--ink-3)] mb-2">{t("routes-frontera.kicker_hero")}</div>
          <h1 className="text-3xl md:text-4xl font-medium tracking-tight mb-3 text-[var(--ink)]">
            {t("routes-frontera.hero_title")}
          </h1>
          <p className="text-[var(--ink-2)] leading-relaxed max-w-3xl text-[15px]">
            {t("routes-frontera.hero_lede")}
          </p>
          <p className="text-xs text-[var(--ink-3)] mt-3">
            <Link to="/soberania-computo" className="text-[var(--accent)] hover:underline">
              {t("routes-frontera.isc_link_prefix")}{" "}
              <span className="text-[var(--ink-2)]">{t("routes-frontera.isc_link_name")}</span>
            </Link>{" "}
            {t("routes-frontera.isc_link_suffix")}
          </p>
        </header>

        {failed && (
          <EmptyState
            glyph="◌"
            kicker={t("routes-frontera.load_failed_kicker")}
            body={t("routes-frontera.load_failed_body")}
          />
        )}

        {index && totals && (
          <>
            {/* ── corpus at a glance ─────────────────────────────────────── */}
            <section className="mb-5" aria-labelledby="cobertura-h">
              <h2 id="cobertura-h" className="sr-only">
                {t("routes-frontera.coverage_title")}
              </h2>
              <ScrollableX bleed>
                <div className="flex gap-3 min-w-[620px] sm:min-w-0">
                  {[
                    { k: "countries", label: t("routes-frontera.stat_countries"), v: index.countries },
                    { k: "indicators", label: t("routes-frontera.stat_indicators"), v: index.indicators_per_country },
                    { k: "values", label: t("routes-frontera.stat_values"), v: totals.sourced },
                    { k: "zeros", label: t("routes-frontera.stat_zeros"), v: totals.sourced_zero },
                    { k: "nosource", label: t("routes-frontera.stat_nosource"), v: totals.no_source },
                    { k: "sources", label: t("routes-frontera.stat_sources"), v: index.sources.length },
                  ].map((s) => (
                    <div
                      key={s.k}
                      className="flex-1 border border-[var(--hairline)] bg-[var(--paper)] rounded-[2px] px-3 py-2"
                    >
                      <div className="font-mono text-[20px] tabular-nums text-[var(--ink)] leading-none">
                        {s.v.toLocaleString(FRONTIER_LOCALE[lang])}
                      </div>
                      <div className="kicker text-[var(--ink-3)] mt-1.5 leading-snug">
                        {s.label}
                      </div>
                    </div>
                  ))}
                </div>
              </ScrollableX>
            </section>

            <StateLegend className="mb-6" />

            {/* ── measured absences ──────────────────────────────────────── */}
            <section className="mb-8" aria-labelledby="ausencias-h">
              <div className="flex items-baseline justify-between gap-3 flex-wrap mb-2">
                <h2
                  id="ausencias-h"
                  className="text-lg font-medium tracking-tight text-[var(--ink)]"
                >
                  {t("routes-frontera.absence_title")}
                </h2>
                <span className="kicker text-[var(--ink-3)]">
                  {corpus.size < index.countries
                    ? t("routes-frontera.corpus_loading", {
                        done: corpus.size,
                        total: index.countries,
                      })
                    : t("routes-frontera.corpus_ready", { total: corpus.size })}
                </span>
              </div>
              <p className="text-[13px] text-[var(--ink-2)] leading-relaxed max-w-3xl mb-3">
                {t("routes-frontera.absence_lede")}
              </p>
              {absences.length === 0 ? (
                <div className="border border-dashed border-[var(--hairline)] rounded-[2px] px-3 py-6 text-center kicker text-[var(--ink-3)]">
                  {t("routes-frontera.absence_waiting")}
                </div>
              ) : (
                <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 min-w-0">
                  {absences.map((f) => (
                    <AbsenceCard key={f.id} finding={f} lang={lang} onPickDomain={openDomain} />
                  ))}
                </ul>
              )}
            </section>

            {/* ── the ten domains ────────────────────────────────────────── */}
            <section className="mb-8 scroll-mt-4" id="dominios" aria-labelledby="dominios-h">
              <div className="flex items-baseline justify-between gap-3 flex-wrap mb-3">
                <h2
                  id="dominios-h"
                  className="text-lg font-medium tracking-tight text-[var(--ink)]"
                >
                  {t("routes-frontera.domains_title")}
                </h2>
                <div className="flex items-center gap-1.5">
                  {(["domain", "country"] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setMode(m)}
                      className={
                        mode === m
                          ? "px-2 py-0.5 text-[11px] font-mono rounded-[2px] border border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-2)]"
                          : "px-2 py-0.5 text-[11px] font-mono rounded-[2px] border border-[var(--hairline)] text-[var(--ink-2)] hover:border-[var(--accent)]/40 hover:text-[var(--ink)] transition-colors"
                      }
                    >
                      {m === "domain"
                        ? t("routes-frontera.mode_domain")
                        : t("routes-frontera.mode_country")}
                    </button>
                  ))}
                </div>
              </div>

              <ScrollableX bleed className="mb-3">
                <div className="flex gap-1.5 pb-1">
                  {index.domains.map((d) => {
                    const on = d.id === domainId && mode === "domain";
                    return (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => openDomain(d.id)}
                        className={
                          on
                            ? "px-2 py-1 text-[11px] font-mono rounded-[2px] border border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-2)] whitespace-nowrap"
                            : "px-2 py-1 text-[11px] font-mono rounded-[2px] border border-[var(--hairline)] text-[var(--ink-2)] hover:border-[var(--accent)]/40 hover:text-[var(--ink)] transition-colors whitespace-nowrap"
                        }
                      >
                        {pickSuffixed(d, "label", lang)}{" "}
                        <span className="text-[var(--ink-3)]">{d.indicators}</span>
                      </button>
                    );
                  })}
                </div>
              </ScrollableX>

              {mode === "domain" ? (
                <DomainPanel
                  key={domainId}
                  domainLabel={domain ? pickSuffixed(domain, "label", lang) : domainId}
                  note={domain ? pickSuffixed(domain, "note", lang) : ""}
                  countriesWithValue={domain?.countries_with_value ?? 0}
                  totalCountries={index.countries}
                  indicatorIds={domainIndicatorIds}
                  corpus={corpus}
                  lang={lang}
                  sampleById={sampleById}
                  srcUrls={srcUrls}
                  onPickCountry={openCountry}
                />
              ) : (
                <CountryPanel
                  index={index}
                  file={corpus.get(iso) ?? null}
                  iso={iso}
                  options={countryOptions}
                  onPick={setIso}
                  lang={lang}
                />
              )}
            </section>

            {/* ── coverage matrix ────────────────────────────────────────── */}
            <CoverageMatrix index={index} lang={lang} onPickDomain={openDomain} onPickCountry={openCountry} />

            {/* ── retired indicators ─────────────────────────────────────── */}
            <section className="mb-8" aria-labelledby="retirados-h">
              <h2
                id="retirados-h"
                className="text-lg font-medium tracking-tight text-[var(--ink)] mb-2"
              >
                {t("routes-frontera.retired_title")}
              </h2>
              <p className="text-[13px] text-[var(--ink-2)] leading-relaxed max-w-3xl mb-3">
                {t("routes-frontera.retired_lede")}
              </p>
              <ul className="grid md:grid-cols-2 gap-3">
                {index.retired.map((r) => (
                  <li
                    key={r.id}
                    className="border border-[var(--hairline)] bg-[var(--paper)] rounded-[2px] p-3"
                  >
                    <div className="flex items-baseline justify-between gap-2 flex-wrap">
                      <code
                        className={`font-mono text-[12px] text-[var(--ink)] ${
                          r.verdict === "kept" ? "" : "line-through"
                        }`}
                        style={{ textDecorationColor: verdictColor(r.verdict) }}
                      >
                        {r.id}
                      </code>
                      <span
                        className="kicker border px-1 py-0.5 leading-none"
                        style={{
                          color: verdictColor(r.verdict),
                          borderColor: `color-mix(in srgb, ${verdictColor(r.verdict)} 40%, transparent)`,
                        }}
                      >
                        {VERDICT_KEY[r.verdict] ? t(VERDICT_KEY[r.verdict]) : r.verdict}
                      </span>
                    </div>
                    <p className="text-[12px] text-[var(--ink-2)] leading-snug mt-2">
                      {pickSuffixed(r, "reason", lang)}
                    </p>
                    <div className="mt-2 pt-2 border-t border-[var(--hairline-2)] text-[11px] text-[var(--ink-3)]">
                      {r.replaced_by.length === 0 ? (
                        t("routes-frontera.retired_no_replacement")
                      ) : (
                        <>
                          {t("routes-frontera.retired_replaced_by")}{" "}
                          <span className="font-mono text-[var(--ink-2)]">
                            {r.replaced_by.join(" · ")}
                          </span>
                        </>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </section>

            {/* ── sources ────────────────────────────────────────────────── */}
            <section className="mb-8" aria-labelledby="fuentes-h">
              <h2
                id="fuentes-h"
                className="text-lg font-medium tracking-tight text-[var(--ink)] mb-2"
              >
                {t("routes-frontera.sources_title", { n: index.sources.length })}
              </h2>
              <p className="text-[13px] text-[var(--ink-2)] leading-relaxed max-w-3xl mb-3">
                {t("routes-frontera.sources_lede")}
              </p>
              <ul className="grid md:grid-cols-2 gap-2">
                {[...index.sources]
                  .sort((a, b) => a.name.localeCompare(b.name, FRONTIER_LOCALE[lang]))
                  .map((s) => {
                    const url = srcUrls.get(s.key);
                    return (
                      <li
                        key={s.key}
                        className="border border-[var(--hairline)] bg-[var(--paper)] rounded-[2px] px-3 py-2"
                      >
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="text-[12px] text-[var(--ink)] leading-snug min-w-0">
                            {url ? (
                              <a
                                href={url}
                                target="_blank"
                                rel="noreferrer"
                                className="text-[var(--cite)] hover:underline"
                              >
                                {s.name} ↗
                              </a>
                            ) : (
                              s.name
                            )}
                          </span>
                          <span className="kicker text-[var(--ink-3)] border border-[var(--hairline)] px-1 py-0.5 leading-none whitespace-nowrap">
                            {s.license}
                          </span>
                        </div>
                        <p className="text-[11px] text-[var(--ink-3)] leading-snug mt-1.5">
                          {pickSuffixed(s, "counts", lang)}
                        </p>
                      </li>
                    );
                  })}
              </ul>
            </section>

            <p className="text-[11px] text-[var(--ink-3)] font-mono leading-relaxed">
              {t("routes-frontera.footer_stamp", {
                date: index.generated_at.slice(0, 10),
                schema: index.schema_version,
              })}
            </p>
          </>
        )}

        {!index && !failed && (
          <div className="border border-[var(--hairline)] rounded-[2px] px-3 py-10 text-center kicker text-[var(--ink-3)]">
            {t("routes-frontera.loading")}
          </div>
        )}
      </main>
    </>
  );
}

/* ─────────────────────────────────────────────────────────── domain panel ─── */

function DomainPanel({
  domainLabel,
  note,
  countriesWithValue,
  totalCountries,
  indicatorIds,
  corpus,
  lang,
  sampleById,
  srcUrls,
  onPickCountry,
}: {
  domainLabel: string;
  note: string;
  countriesWithValue: number;
  totalCountries: number;
  indicatorIds: string[];
  corpus: FrontierCorpus;
  lang: Lang;
  sampleById: Map<string, FrontierIndicator>;
  srcUrls: Map<string, string>;
  onPickCountry: (iso3: string) => void;
}) {
  const t = useT();
  return (
    <div>
      <div className="border-l-2 border-[var(--accent)] pl-3 mb-4">
        <div className="flex items-baseline gap-2 flex-wrap">
          <h3 className="text-[15px] text-[var(--ink)]">{domainLabel}</h3>
          <span className="kicker text-[var(--ink-3)]">
            {t("routes-frontera.domain_coverage", {
              n: countriesWithValue,
              total: totalCountries,
            })}
          </span>
        </div>
        <p className="text-[13px] text-[var(--ink-2)] leading-relaxed max-w-3xl mt-1.5">{note}</p>
      </div>

      {indicatorIds.length === 0 ? (
        <EmptyState
          glyph="◯"
          kicker={t("routes-frontera.domain_empty_kicker")}
          body={t("routes-frontera.domain_empty_body")}
        />
      ) : corpus.size === 0 ? (
        <div className="border border-dashed border-[var(--hairline)] rounded-[2px] px-3 py-8 text-center kicker text-[var(--ink-3)]">
          {t("routes-frontera.domain_waiting")}
        </div>
      ) : (
        <ul className="grid gap-3">
          {indicatorIds.map((id) => (
            <IndicatorBlock
              key={id}
              indicatorId={id}
              corpus={corpus}
              lang={lang}
              onPickCountry={onPickCountry}
              sourceUrl={srcUrls.get(sampleById.get(id)?.source_key ?? "")}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

/* ────────────────────────────────────────────────────────── country panel ─── */

function CountryPanel({
  index,
  file,
  iso,
  options,
  onPick,
  lang,
}: {
  index: FrontierIndex;
  file: FrontierCountryFile | null;
  iso: string;
  options: { iso3: string; name: string }[];
  onPick: (iso3: string) => void;
  lang: Lang;
}) {
  const t = useT();
  return (
    <div>
      <div className="flex items-center gap-2 flex-wrap mb-4">
        <label htmlFor="frontera-country" className="kicker text-[var(--ink-3)]">
          {t("routes-frontera.country_picker_label")}
        </label>
        <select
          id="frontera-country"
          value={iso}
          onChange={(e) => onPick(e.target.value)}
          className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] px-2 py-1 text-[13px] text-[var(--ink)] focus:border-[var(--accent)] outline-none"
        >
          {options.map((o) => (
            <option key={o.iso3} value={o.iso3}>
              {o.name}
            </option>
          ))}
        </select>
        {file && (
          <span className="kicker text-[var(--ink-3)]">
            {t("routes-frontera.country_summary", {
              sourced: file.summary.sourced,
              zeros: file.summary.sourced_zero,
              none: file.summary.no_source,
            })}
          </span>
        )}
      </div>

      {!file ? (
        <div className="border border-dashed border-[var(--hairline)] rounded-[2px] px-3 py-8 text-center kicker text-[var(--ink-3)]">
          {t("routes-frontera.country_waiting")}
        </div>
      ) : (
        <div className="space-y-5">
          {index.domains.map((d) => {
            const rows = file.indicators.filter((i) => i.domain === d.id);
            if (rows.length === 0) return null;
            return (
              <div key={d.id}>
                <div className="kicker text-[var(--ink-3)] mb-2 border-b border-[var(--hairline)] pb-1">
                  {pickSuffixed(d, "label", lang)}
                </div>
                <ul className="grid sm:grid-cols-2 gap-x-5 gap-y-1.5">
                  {rows.map((ind) => {
                    const state = stateOf(ind);
                    return (
                      <li
                        key={ind.id}
                        className="flex items-baseline justify-between gap-2 border-b border-[var(--hairline-2)] pb-1"
                      >
                        <span className="text-[12px] text-[var(--ink-2)] leading-snug min-w-0 flex items-baseline gap-1.5">
                          <StateMark state={state} size={9} />
                          <span className="min-w-0">{pickSuffixed(ind, "label", lang)}</span>
                        </span>
                        <span className="text-[12px] whitespace-nowrap flex items-baseline gap-1.5">
                          {state === "none" ? (
                            <StateChip state="none" />
                          ) : (
                            <>
                              <FrontierValue ind={ind} iso3={file.iso3} lang={lang} />
                              {ind.as_of && (
                                <span className="kicker text-[var(--ink-3)]">{ind.as_of}</span>
                              )}
                            </>
                          )}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
          <p className="text-[11px] text-[var(--ink-3)] leading-relaxed">
            {t("routes-frontera.country_units_note")}
          </p>
        </div>
      )}
    </div>
  );
}

/* ───────────────────────────────────────────────────────── coverage matrix ── */

function CoverageMatrix({
  index,
  lang,
  onPickDomain,
  onPickCountry,
}: {
  index: FrontierIndex;
  lang: Lang;
  onPickDomain: (id: string) => void;
  onPickCountry: (iso3: string) => void;
}) {
  const t = useT();
  const maxPerDomain = useMemo(() => {
    const m = new Map<string, number>();
    for (const d of index.domains) m.set(d.id, Math.max(1, d.indicators));
    return m;
  }, [index]);

  return (
    <section className="mb-8" aria-labelledby="matriz-h">
      <h2 id="matriz-h" className="text-lg font-medium tracking-tight text-[var(--ink)] mb-2">
        {t("routes-frontera.matrix_title")}
      </h2>
      <p className="text-[13px] text-[var(--ink-2)] leading-relaxed max-w-3xl mb-3">
        {pickSuffixed(index, "ranking_means", lang)}
      </p>
      <ScrollableX bleed>
        <table className="min-w-[620px] w-full border-collapse text-[11px]">
          <thead>
            <tr>
              <th className="kicker text-[var(--ink-3)] font-normal text-left py-1 pr-2 sticky left-0 bg-[var(--bg)]">
                {t("routes-frontera.matrix_col_country")}
              </th>
              {index.domains.map((d) => (
                <th key={d.id} className="py-1 px-1 align-bottom">
                  <button
                    type="button"
                    onClick={() => onPickDomain(d.id)}
                    title={pickSuffixed(d, "label", lang)}
                    className="kicker text-[var(--ink-3)] hover:text-[var(--accent)] font-normal"
                    style={{ writingMode: "vertical-rl", transform: "rotate(180deg)" }}
                  >
                    {pickSuffixed(d, "label", lang)}
                  </button>
                </th>
              ))}
              <th className="kicker text-[var(--ink-3)] font-normal text-right py-1 pl-2 whitespace-nowrap">
                {t("routes-frontera.matrix_col_values")}
              </th>
            </tr>
          </thead>
          <tbody>
            {index.countries_by_sourced_values_desc.map((c) => (
              <tr key={c.iso3} className="border-t border-[var(--hairline-2)]">
                <td className="py-1 pr-2 sticky left-0 bg-[var(--bg)]">
                  <button
                    type="button"
                    onClick={() => onPickCountry(c.iso3)}
                    className="text-[var(--ink-2)] hover:text-[var(--accent)] whitespace-nowrap"
                  >
                    {countryName(c.iso3, lang) || c.iso3}
                  </button>
                </td>
                {index.domains.map((d) => {
                  const n = c.by_domain[d.id] ?? 0;
                  const total = maxPerDomain.get(d.id) ?? 1;
                  const share = total > 0 ? n / total : 0;
                  const step = n === 0 ? null : Math.min(13, Math.max(3, Math.round(share * 12)));
                  return (
                    <td key={d.id} className="py-1 px-1 text-center">
                      <span
                        title={`${countryName(c.iso3, lang) || c.iso3} · ${pickSuffixed(d, "label", lang)}: ${n}/${d.indicators}`}
                        className="inline-flex items-center justify-center w-[26px] h-[16px] rounded-[2px] font-mono text-[9px] tabular-nums"
                        style={
                          step === null
                            ? {
                                border: "1px dashed var(--ink-3)",
                                color: "var(--ink-3)",
                                background:
                                  "repeating-linear-gradient(45deg, transparent, transparent 2px, var(--hairline) 2px, var(--hairline) 3px)",
                              }
                            : {
                                background: `var(--seq-${step})`,
                                color: step > 7 ? "var(--accent-contrast)" : "var(--ink)",
                              }
                        }
                      >
                        {n === 0 ? "—" : n}
                      </span>
                    </td>
                  );
                })}
                <td className="py-1 pl-2 text-right font-mono tabular-nums text-[var(--ink-2)] whitespace-nowrap">
                  {c.sourced + c.sourced_zero}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollableX>
      <p className="text-[11px] text-[var(--ink-3)] leading-relaxed mt-2">
        {t("routes-frontera.matrix_note")}
      </p>
    </section>
  );
}
