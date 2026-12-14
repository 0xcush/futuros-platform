import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useLang, useT } from "@/i18n/I18nProvider";
import { TopNav } from "@/components/TopNav";
import { countryName as localizedCountryName } from "@/lib/localize-geo";
import { Sparkline } from "@/components/charts/Sparkline";
import { getCompositeSeries, getCompositeDelta5y } from "@/lib/scores-data";

// === payload shapes (mirror public/data/agi-economy/endowment.json) ===
type Lang = "es" | "en" | "pt";

interface ML {
  [k: string]: string | undefined;
}

interface Cite {
  id: string;
  url: string;
  source: string;
  title: string;
  year?: number;
}

interface Provenance {
  method?: "derived" | "derived-external" | "frontier-estimate";
  formula_es?: string;
  formula_en?: string;
}

interface ExtSource {
  url?: string | null;
  label?: string | null;
  detail_es?: string;
  detail_en?: string;
  /** Not baked yet (0/100 source blocks) — declared so ml() resolves PT the
   *  moment endowment.json starts carrying it, instead of silently pinning ES. */
  detail_pt?: string;
}

interface Capital {
  pension_usd?: number | null;
  swf_usd?: number | null;
  population?: number | null;
  ai_exposure_pct?: number | null;
  ubc_pc?: number;
  readiness?: number;
  note_es?: string;
  note_en?: string;
  source_url?: string | null;
  source_label?: string | null;
}

interface DimensionDef extends ML {
  key: string;
}

interface BasketItem {
  /** UN Comtrade section name, English — the unsuffixed field IS the EN text here,
   *  unlike every other record in this payload (which is ES-based). */
  sector?: string;
  sector_es?: string;
  sector_en?: string;
  sector_pt?: string;
  share_pct?: number;
  erosion_coef?: number;
}

interface CountryRow {
  iso3: string;
  endowment: Record<string, number>;
  reshoring: number;
  citations?: Record<string, string | null>;
  sources?: Record<string, ExtSource>;
  capital?: Capital;
  reshoring_basket?: BasketItem[];
  [k: string]: unknown;
}

interface Payload {
  generated_at?: string;
  thesis: ML;
  gap_quote: ML & { author?: string };
  mechanism: ML[];
  scenarios: (ML & { key: string; drivers_es?: string[]; drivers_en?: string[]; drivers_pt?: string[] })[];
  dimensions: DimensionDef[];
  reshoring: ML;
  capital_lever: ML;
  playbook: ML[];
  countries: CountryRow[];
}

// Pick a language field with es fallback (pt → es, like the rest of the app).
function ml(obj: ML | undefined, base: string, lang: Lang): string {
  if (!obj) return "";
  return (obj[`${base}_${lang}`] as string) ?? (obj[`${base}_es`] as string) ?? "";
}

// geographies.ts ships name_en/name_pt for all 25 countries; the shared resolver
// falls back to the ES `name`, so ES output is unchanged.
const countryName = (iso3: string, lang: Lang) => localizedCountryName(iso3, lang) || iso3;

function composite(row: CountryRow): number {
  const vals = Object.values(row.endowment);
  if (!vals.length) return 0;
  return Math.round(vals.reduce((a, b) => a + b, 0) / vals.length);
}

function fmtUsd(n?: number | null): string {
  if (!n) return "—";
  if (n >= 1e9) return `$${(n / 1e9).toFixed(n >= 1e11 ? 0 : 1)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(0)}M`;
  return `$${n}`;
}

/** Illustrative post-AGI "net position 2035" for a country, given scenario knobs.
 *  payoff of scarce complements (scaled by build-out) − export erosion (scaled by
 *  automation speed) + capital ownership offset (scaled by allocation). A transparent
 *  toy model, not a forecast. */
function netPosition(c: CountryRow, automation: number, buildout: number, capitalAlloc: number): number {
  const endow = composite(c);
  const reshore = c.reshoring ?? 0;
  const cap = c.capital?.readiness ?? 0;
  const payoff = endow * (0.5 + 0.5 * buildout);
  const loss = reshore * automation;
  const offset = cap * capitalAlloc;
  return Math.round(payoff - 0.6 * loss + 0.4 * offset);
}

type TFn = (k: string, params?: Record<string, string | number>) => string;

/** Rule-based "binding constraint" for a country — the single most actionable
 *  lever, the way the ISC names a bottleneck. Reshoring risk first, then the
 *  capital gap, then the weakest complement, else a well-positioned read. */
function bindingInsight(c: CountryRow, t: TFn): string {
  const endow = composite(c);
  const reshore = c.reshoring ?? 0;
  const capReady = c.capital?.readiness ?? 0;
  const dims = Object.entries(c.endowment);
  const strong = dims.reduce((a, b) => (b[1] > a[1] ? b : a), dims[0] ?? ["", 0]);
  const weak = dims.reduce((a, b) => (b[1] < a[1] ? b : a), dims[0] ?? ["", 0]);
  const dimLabel = (key: string) => (key ? t(`routes-economia-agi.dim_${key}`) : key);
  const s = dimLabel(strong[0]);
  const w = dimLabel(weak[0]);
  if (reshore >= 55)
    return t("routes-economia-agi.binding_reshoring", { reshore, strong: s });
  if (capReady < 25 && endow >= 50)
    return t("routes-economia-agi.binding_capital", { strong: s });
  if (weak[1] < 35)
    return t("routes-economia-agi.binding_bottleneck", { weak: w, val: weak[1] });
  return t("routes-economia-agi.binding_well", { strong: s });
}

/** "The region at a glance" — aggregate framing strip above the explorer. */
function RegionalRollup({ countries, capitalLever }: { countries: CountryRow[]; capitalLever: ML; lang: Lang }) {
  const t = useT();
  const n = countries.length || 1;
  const meanEndow = Math.round(countries.reduce((s, c) => s + composite(c), 0) / n);
  const meanReshore = Math.round(countries.reduce((s, c) => s + (c.reshoring ?? 0), 0) / n);
  const total = (capitalLever as unknown as { regional_total_usd?: number }).regional_total_usd;
  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-6 gap-y-3 border border-[var(--hairline)] bg-[var(--paper)] p-4 mt-8">
      <Stat label={t("routes-economia-agi.rollup_countries")} value={`${n}`} />
      <Stat
        label={t("routes-economia-agi.rollup_mean_endowment")}
        value={`${meanEndow}`}
      />
      <Stat label={t("routes-economia-agi.rollup_mean_reshoring")} value={`${meanReshore}`} />
      <Stat label={t("routes-economia-agi.rollup_capital_base")} value={fmtUsd(total)} />
    </div>
  );
}

type SortKey = "endowment" | "reshoring" | "name";

export function EconomiaAgiPage() {
  const { lang } = useLang();
  const t = useT();
  const [data, setData] = useState<Payload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [sort, setSort] = useState<SortKey>("endowment");
  const [cites, setCites] = useState<Map<string, Cite>>(new Map());

  useEffect(() => {
    let alive = true;
    fetch("/data/agi-economy/endowment.json")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((p: Payload) => {
        if (!alive) return;
        setData(p);
        // Open on the ?country= deep-link if valid; else the highest-endowment country.
        const urlIso = new URLSearchParams(window.location.search).get("country")?.toUpperCase();
        const fromUrl = urlIso && p.countries.some((c) => c.iso3 === urlIso) ? urlIso : null;
        const top = [...p.countries].sort((a, b) => composite(b) - composite(a))[0];
        setSelected(fromUrl ?? top?.iso3 ?? null);
      })
      .catch((e) => alive && setError(String(e)));
    return () => {
      alive = false;
    };
  }, []);

  // Keep ?country= in the URL in sync with the selection so any country view is
  // shareable (replaceState — no history spam as the user clicks around).
  useEffect(() => {
    if (!selected) return;
    const u = new URL(window.location.href);
    if (u.searchParams.get("country") === selected) return;
    u.searchParams.set("country", selected);
    window.history.replaceState({}, "", u);
  }, [selected]);

  // Citation registry — resolves a derived dimension's citation_id to its
  // specific source record so every figure deep-links (never a generic landing).
  useEffect(() => {
    let alive = true;
    fetch("/data/citations.json")
      .then((r) => (r.ok ? r.json() : []))
      .then((arr: Cite[]) => {
        if (alive && Array.isArray(arr)) setCites(new Map(arr.map((c) => [c.id, c])));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const ranked = useMemo(() => {
    if (!data) return [];
    const rows = data.countries.map((c) => ({ row: c, score: composite(c) }));
    rows.sort((a, b) => {
      if (sort === "reshoring") return b.row.reshoring - a.row.reshoring;
      if (sort === "name") return countryName(a.row.iso3, lang).localeCompare(countryName(b.row.iso3, lang));
      return b.score - a.score;
    });
    return rows;
  }, [data, sort, lang]);

  const current = useMemo(
    () => data?.countries.find((c) => c.iso3 === selected) ?? null,
    [data, selected],
  );

  if (error) {
    return (
      <div className="min-h-screen bg-[var(--bg)] text-[var(--ink)]">
        <TopNav crumb={t("routes-economia-agi.crumb")} />
        <main className="max-w-[1100px] mx-auto px-6 py-10">
          <div className="text-[var(--bad)]">{t("routes-economia-agi.error_label", { error })}</div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--ink)]">
      <TopNav crumb={t("routes-economia-agi.crumb")} />

      <main className="max-w-[1100px] mx-auto px-6 py-10 pb-24">
        {/* Breadcrumb */}
        <nav className="kicker mb-6 flex items-baseline gap-2">
          <Link to="/atlas" className="text-[var(--ink-3)] hover:text-[var(--ink)]">
            {t("routes-economia-agi.breadcrumb_atlas")}
          </Link>
          <span className="text-[var(--ink-3)]">/</span>
          <span className="text-[var(--ink-2)]">{t("routes-economia-agi.breadcrumb_current")}</span>
        </nav>

        {!data ? (
          <div className="kicker text-[var(--ink-3)]">{t("routes-economia-agi.loading")}</div>
        ) : (
          <>
            {/* === Header / thesis === */}
            <header className="mb-12">
              <div className="kicker text-[var(--accent)] mb-3">{ml(data.thesis, "kicker", lang)}</div>
              <h1 className="text-3xl md:text-4xl font-medium tracking-tight mb-4 max-w-3xl">
                {ml(data.thesis, "title", lang)}
              </h1>
              <p className="text-[15px] text-[var(--ink-2)] leading-relaxed max-w-3xl">
                {ml(data.thesis, "lede", lang)}
              </p>
              <p className="text-xs text-[var(--ink-3)] mt-4 max-w-3xl">
                {ml(data.thesis, "attribution", lang)}{" "}
                <a
                  href={(data.thesis.attribution_url as string) ?? "#"}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[var(--accent)] hover:underline"
                >
                  ↗
                </a>
              </p>
            </header>

            {/* === Regional rollup === */}
            <RegionalRollup countries={data.countries} capitalLever={data.capital_lever} lang={lang} />

            {/* === Mechanism (Baumol) === */}
            <Section label={t("routes-economia-agi.section_mechanism")}>
              <div className="grid md:grid-cols-3 gap-3">
                {data.mechanism.map((m, i) => (
                  <div key={i} className="border border-[var(--hairline)] bg-[var(--paper)] p-4">
                    <div className="font-mono text-[var(--accent)] text-sm mb-2">0{m.step ?? i + 1}</div>
                    <div className="text-sm font-medium mb-1.5">{ml(m, "title", lang)}</div>
                    <p className="text-[13px] text-[var(--ink-2)] leading-relaxed">{ml(m, "body", lang)}</p>
                    {i < data.mechanism.length - 1 && (
                      <div className="hidden md:block text-[var(--ink-3)] text-right mt-2 font-mono">→</div>
                    )}
                  </div>
                ))}
              </div>
            </Section>

            {/* === Gap quote (Imas) === */}
            <section className="my-12 border-l-2 border-[var(--accent)] pl-5 max-w-3xl">
              <blockquote className="text-lg md:text-xl font-medium leading-snug text-[var(--ink)]">
                {ml(data.gap_quote, "text", lang)}
              </blockquote>
              <div className="kicker text-[var(--ink-3)] mt-2">{data.gap_quote.author}</div>
              <p className="text-[13px] text-[var(--ink-2)] leading-relaxed mt-3">
                {ml(data.gap_quote, "note", lang)}
              </p>
            </section>

            {/* === Scenario fork === */}
            <Section label={t("routes-economia-agi.section_scenarios")}>
              <div className="grid md:grid-cols-2 gap-3">
                {data.scenarios.map((s) => {
                  const up = s.key === "leveling";
                  const drivers =
                    (lang === "en" ? s.drivers_en : lang === "pt" ? s.drivers_pt : s.drivers_es) ??
                    s.drivers_es ??
                    [];
                  return (
                    <div
                      key={s.key}
                      className={`border bg-[var(--paper)] p-5 ${
                        up ? "border-[var(--accent)]" : "border-[var(--bad)]/50"
                      }`}
                    >
                      <div
                        className={`kicker mb-2 ${up ? "text-[var(--accent)]" : "text-[var(--bad)]"}`}
                      >
                        {up ? "↑ " : "↓ "}
                        {ml(s, "title", lang)}
                      </div>
                      <p className="text-[13px] text-[var(--ink-2)] leading-relaxed mb-3">
                        {ml(s, "body", lang)}
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {drivers.map((d) => (
                          <span
                            key={d}
                            className="font-mono text-[10px] px-1.5 py-0.5 border border-[var(--hairline)] text-[var(--ink-3)]"
                          >
                            {d}
                          </span>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </Section>

            {/* === Explorer === */}
            <Section
              label={t("routes-economia-agi.section_explore")}
              help={t("routes-economia-agi.section_explore_help")}
            >
              {/* country chips */}
              <div className="flex flex-wrap gap-1.5 mb-5">
                {ranked.map(({ row }) => (
                  <button
                    key={row.iso3}
                    type="button"
                    onClick={() => setSelected(row.iso3)}
                    className={`font-mono text-[11px] px-2 py-1 border transition-colors ${
                      selected === row.iso3
                        ? "border-[var(--accent)] text-[var(--accent)]"
                        : "border-[var(--hairline)] text-[var(--ink-3)] hover:text-[var(--ink)] hover:border-[var(--ink-3)]"
                    }`}
                  >
                    {row.iso3}
                  </button>
                ))}
              </div>

              {current && (
                <CountryDetail
                  country={current}
                  countries={data.countries}
                  dims={data.dimensions}
                  reshoringDef={data.reshoring}
                  lang={lang}
                  cites={cites}
                />
              )}
            </Section>

            {/* === Regional ranking === */}
            <Section label={t("routes-economia-agi.section_ranking")}>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="border-b border-[var(--hairline)]">
                    <tr className="text-[var(--ink-3)]">
                      <SortTh active={sort === "name"} onClick={() => setSort("name")}>
                        {t("routes-economia-agi.th_country")}
                      </SortTh>
                      <SortTh active={sort === "endowment"} onClick={() => setSort("endowment")} right>
                        {t("routes-economia-agi.th_endowment")}
                      </SortTh>
                      <SortTh active={sort === "reshoring"} onClick={() => setSort("reshoring")} right>
                        {t("routes-economia-agi.th_reshoring_risk")}
                      </SortTh>
                      <th className="text-left py-2 pl-4 font-mono text-[10px] tracking-[0.16em] uppercase">
                        {t("routes-economia-agi.th_edge")}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {ranked.map(({ row, score }) => (
                      <tr
                        key={row.iso3}
                        onClick={() => setSelected(row.iso3)}
                        className={`border-b border-[var(--hairline)]/50 cursor-pointer hover:bg-[var(--paper)] ${
                          selected === row.iso3 ? "bg-[var(--paper)]" : ""
                        }`}
                      >
                        <td className="py-2.5 pr-3">
                          <span className="font-mono text-[10px] text-[var(--ink-3)] mr-2">{row.iso3}</span>
                          {countryName(row.iso3, lang)}
                        </td>
                        <td className="py-2.5 pr-3 text-right">
                          <ScoreCell value={score} />
                        </td>
                        <td className="py-2.5 pr-3 text-right">
                          <ScoreCell value={row.reshoring} risk />
                        </td>
                        <td className="py-2.5 pl-4 text-[13px] text-[var(--ink-2)] max-w-md">
                          {ml(row as unknown as ML, "edge", lang)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Section>

            {/* === Scenario model (explorable) === */}
            <Section
              label={t("routes-economia-agi.section_scenario_model")}
              help={t("routes-economia-agi.section_scenario_model_help")}
            >
              <ScenarioModel countries={data.countries} lang={lang} selected={selected} onSelect={setSelected} />
            </Section>

            {/* === Capital lever === */}
            <section className="mt-12 border border-[var(--accent)]/40 bg-[var(--paper)] p-5 max-w-3xl">
              <div className="kicker text-[var(--accent)] mb-2">{ml(data.capital_lever, "title", lang)}</div>
              <p className="text-[13px] text-[var(--ink-2)] leading-relaxed mb-3">{ml(data.capital_lever, "body", lang)}</p>
              {(() => {
                const cl = data.capital_lever as unknown as {
                  regional_total_usd?: number;
                  regional_pension_usd?: number;
                  regional_swf_usd?: number;
                };
                return (
                  <div className="flex flex-wrap gap-x-8 gap-y-3 border-t border-[var(--hairline)] pt-3">
                    <Stat
                      label={t("routes-economia-agi.cap_regional_base")}
                      value={fmtUsd(cl.regional_total_usd)}
                    />
                    <Stat
                      label={t("routes-economia-agi.cap_funded_pensions")}
                      value={fmtUsd(cl.regional_pension_usd)}
                    />
                    <Stat
                      label={t("routes-economia-agi.cap_sovereign_funds")}
                      value={fmtUsd(cl.regional_swf_usd)}
                    />
                  </div>
                );
              })()}
            </section>

            {/* === Playbook === */}
            <Section label={t("routes-economia-agi.section_playbook")}>
              <div className="grid md:grid-cols-2 gap-3">
                {data.playbook.map((p, i) => (
                  <div key={i} className="border border-[var(--hairline)] bg-[var(--paper)] p-4">
                    <div className="text-sm font-medium mb-1.5">
                      <span className="font-mono text-[var(--accent)] mr-2">0{i + 1}</span>
                      {ml(p, "title", lang)}
                    </div>
                    <p className="text-[13px] text-[var(--ink-2)] leading-relaxed">{ml(p, "body", lang)}</p>
                  </div>
                ))}
              </div>
              <div className="flex flex-wrap gap-4 mt-4 text-[13px]">
                <Link to="/pilotos" className="text-[var(--accent)] hover:underline font-mono">
                  {t("routes-economia-agi.link_bankable_pilots")}
                </Link>
                <Link to="/gobernanza" className="text-[var(--accent)] hover:underline font-mono">
                  {t("routes-economia-agi.link_governance")}
                </Link>
                <Link to="/atlas" className="text-[var(--accent)] hover:underline font-mono">
                  {t("routes-economia-agi.link_10dim_atlas")}
                </Link>
              </div>
            </Section>

            {/* === Sources === */}
            <section className="mt-14 border-t border-[var(--hairline)] pt-6">
              <div className="kicker text-[var(--ink-3)] mb-3">{t("routes-economia-agi.sources")}</div>
              <ul className="flex flex-wrap gap-x-6 gap-y-1.5 text-xs text-[var(--ink-3)]">
                {data.dimensions.map((d) => (
                  <li key={d.key}>
                    <span className="text-[var(--ink-2)]">{ml(d, "label", lang)}:</span>{" "}
                    <a
                      href={(d.source_url as string) ?? "#"}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="hover:text-[var(--accent)] hover:underline"
                    >
                      {d.source as string}
                    </a>
                  </li>
                ))}
                <li>
                  <span className="text-[var(--ink-2)]">{ml(data.reshoring, "label", lang)}:</span>{" "}
                  <a
                    href={(data.reshoring.source_url as string) ?? "#"}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="hover:text-[var(--accent)] hover:underline"
                  >
                    {data.reshoring.source as string}
                  </a>
                </li>
              </ul>
              <p className="text-[11px] text-[var(--ink-3)] mt-4 max-w-3xl leading-relaxed">
                {t("routes-economia-agi.sources_note")}
              </p>
            </section>
          </>
        )}
      </main>

      <footer className="border-t border-[var(--hairline)] mt-8 px-6 py-4 kicker text-[var(--ink-3)]">
        {t("routes-economia-agi.footer")}
      </footer>
    </div>
  );
}

function Section({ label, help, children }: { label: string; help?: string; children: React.ReactNode }) {
  return (
    <section className="mt-12">
      <h2 className="font-mono text-[12px] tracking-[0.22em] uppercase text-[var(--ink-2)] mb-1">{label}</h2>
      {help && <p className="text-[13px] text-[var(--ink-3)] mb-4 max-w-3xl leading-relaxed">{help}</p>}
      <div className={help ? "" : "mt-3"}>{children}</div>
    </section>
  );
}

function SortTh({
  children,
  active,
  onClick,
  right,
}: {
  children: React.ReactNode;
  active: boolean;
  onClick: () => void;
  right?: boolean;
}) {
  return (
    <th className={`py-2 ${right ? "text-right pr-3" : "text-left pr-3"}`}>
      <button
        type="button"
        onClick={onClick}
        className={`font-mono text-[10px] tracking-[0.16em] uppercase transition-colors ${
          active ? "text-[var(--accent)]" : "text-[var(--ink-3)] hover:text-[var(--ink)]"
        }`}
      >
        {children}
        {active ? " ↓" : ""}
      </button>
    </th>
  );
}

function ScoreCell({ value, risk }: { value: number; risk?: boolean }) {
  const color = risk ? "text-[var(--bad)]" : "text-[var(--accent)]";
  return <span className={`font-mono tabular-nums ${value >= 50 ? color : "text-[var(--ink-2)]"}`}>{value}</span>;
}

/**
 * Deep-link to the specific cited source record for a derived figure. Falls back
 * to a muted "§?" when a citation can't be resolved, so missing provenance stays
 * visible instead of silently passing.
 */
function SourceLink({ id, cites }: { id?: string | null; cites: Map<string, Cite> }) {
  const t = useT();
  if (!id) return null;
  const c = cites.get(id);
  if (!c) {
    return (
      <span className="font-mono text-[10px] text-[var(--ink-3)]" title={t("routes-economia-agi.citation_unresolved", { id })}>
        §?
      </span>
    );
  }
  return (
    <a
      href={c.url}
      target="_blank"
      rel="noopener noreferrer"
      title={`${c.source} · ${c.title}`}
      className="font-mono text-[10px] text-[var(--ink-3)] hover:text-[var(--accent)] transition-colors"
    >
      §
    </a>
  );
}

/**
 * Deep-link for figures sourced from an external dataset (USGS, FAO, UN WPP, OEC)
 * that carries its own {url, label} rather than an in-repo citation_id.
 */
function ExtSourceLink({ url, label, detail }: { url?: string | null; label?: string | null; detail?: string }) {
  if (!url) return null;
  const title = [label, detail].filter(Boolean).join(" · ");
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      title={title || undefined}
      className="font-mono text-[10px] text-[var(--ink-3)] hover:text-[var(--accent)] transition-colors"
    >
      §
    </a>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="kicker text-[var(--ink-3)] mb-0.5">{label}</div>
      <div className="font-mono text-sm text-[var(--ink)] tabular-nums">{value}</div>
    </div>
  );
}

function Slider({
  label,
  hint,
  value,
  onChange,
}: {
  label: string;
  hint: string;
  value: number;
  onChange: (v: number) => void;
}) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2 mb-1">
        <span className="text-[13px] text-[var(--ink-2)]">{label}</span>
        <span className="font-mono text-[11px] text-[var(--accent)] tabular-nums">{Math.round(value * 100)}%</span>
      </div>
      <input
        type="range"
        min={0}
        max={1}
        step={0.05}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-[var(--accent)]"
      />
      <p className="text-[11px] text-[var(--ink-3)] mt-0.5 leading-snug">{hint}</p>
    </div>
  );
}

/**
 * Explorable scenario model. Three knobs — AGI automation speed, energy+compute
 * build-out, and "buy the index" capital allocation — re-rank every country's
 * illustrative 2035 net position live. A transparent toy, explicitly not a forecast.
 */
function ScenarioModel({
  countries,
  lang,
  selected,
  onSelect,
}: {
  countries: CountryRow[];
  lang: Lang;
  selected: string | null;
  onSelect: (iso: string) => void;
}) {
  const t = useT();
  const [automation, setAutomation] = useState(0.5);
  const [buildout, setBuildout] = useState(0.5);
  const [capitalAlloc, setCapitalAlloc] = useState(0.3);
  const applyPreset = (a: number, b: number, k: number) => {
    setAutomation(a);
    setBuildout(b);
    setCapitalAlloc(k);
  };

  const rows = useMemo(() => {
    return countries
      .map((c) => ({ c, net: netPosition(c, automation, buildout, capitalAlloc) }))
      .sort((a, b) => b.net - a.net);
  }, [countries, automation, buildout, capitalAlloc]);
  const max = Math.max(1, ...rows.map((r) => Math.abs(r.net)));

  return (
    <div className="grid md:grid-cols-[260px_1fr] gap-6">
      {/* knobs */}
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => applyPreset(0.3, 0.85, 0.7)}
            className="font-mono text-[10px] px-2 py-1 border border-[var(--accent)] text-[var(--accent)] hover:bg-[var(--accent)]/10 transition-colors"
          >
            ↑ {t("routes-economia-agi.preset_leveling")}
          </button>
          <button
            type="button"
            onClick={() => applyPreset(0.85, 0.25, 0.1)}
            className="font-mono text-[10px] px-2 py-1 border border-[var(--bad)]/50 text-[var(--bad)] hover:bg-[var(--bad)]/10 transition-colors"
          >
            ↓ {t("routes-economia-agi.preset_left_behind")}
          </button>
          <button
            type="button"
            onClick={() => applyPreset(0.5, 0.5, 0.3)}
            className="font-mono text-[10px] px-2 py-1 border border-[var(--hairline)] text-[var(--ink-3)] hover:text-[var(--ink)] transition-colors"
          >
            {t("routes-economia-agi.preset_reset")}
          </button>
        </div>
        <Slider
          label={t("routes-economia-agi.slider_automation_label")}
          hint={t("routes-economia-agi.slider_automation_hint")}
          value={automation}
          onChange={setAutomation}
        />
        <Slider
          label={t("routes-economia-agi.slider_buildout_label")}
          hint={t("routes-economia-agi.slider_buildout_hint")}
          value={buildout}
          onChange={setBuildout}
        />
        <Slider
          label={t("routes-economia-agi.slider_capital_label")}
          hint={t("routes-economia-agi.slider_capital_hint")}
          value={capitalAlloc}
          onChange={setCapitalAlloc}
        />
        <p className="text-[11px] text-[var(--ink-3)] leading-relaxed border-t border-[var(--hairline)] pt-3">
          {t("routes-economia-agi.scenario_formula_note")}
        </p>
      </div>

      {/* live ranking */}
      <div className="flex flex-col gap-1">
        {rows.map(({ c, net }, i) => {
          const w = (Math.abs(net) / max) * 100;
          const pos = net >= 0;
          return (
            <button
              key={c.iso3}
              type="button"
              onClick={() => onSelect(c.iso3)}
              className={`group flex items-center gap-3 text-left px-2 py-1 border-l-2 transition-colors ${
                selected === c.iso3 ? "border-[var(--accent)] bg-[var(--paper)]" : "border-transparent hover:bg-[var(--paper)]"
              }`}
            >
              <span className="font-mono text-[10px] text-[var(--ink-3)] w-5 text-right tabular-nums">{i + 1}</span>
              <span className="font-mono text-[11px] text-[var(--ink-2)] w-9">{c.iso3}</span>
              <span className="text-[13px] text-[var(--ink-2)] group-hover:text-[var(--ink)] flex-1 truncate">
                {countryName(c.iso3, lang)}
              </span>
              <span className="h-1.5 w-[120px] bg-[var(--hairline)]/40 overflow-hidden shrink-0">
                <span
                  className={`block h-full ${pos ? "bg-[var(--accent)]" : "bg-[var(--bad)]/70"}`}
                  style={{ width: `${w}%` }}
                />
              </span>
              <span
                className={`font-mono text-xs tabular-nums w-9 text-right ${pos ? "text-[var(--accent)]" : "text-[var(--bad)]"}`}
              >
                {net}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function CountryDetail({
  country,
  countries,
  dims,
  reshoringDef,
  lang,
  cites,
}: {
  country: CountryRow;
  countries: CountryRow[];
  dims: DimensionDef[];
  reshoringDef: ML;
  lang: Lang;
  cites: Map<string, Cite>;
}) {
  const t = useT();
  const score = composite(country);
  // Regional context per metric: 1 = highest value among the 25; median for the
  // bar marker. `desc` flips the ranking for reshoring (rank 1 = most exposed).
  const valsOf = (pick: (c: CountryRow) => number) => countries.map(pick).sort((a, b) => a - b);
  const medianOf = (pick: (c: CountryRow) => number) => {
    const v = valsOf(pick);
    if (!v.length) return 0;
    const m = Math.floor(v.length / 2);
    return v.length % 2 ? v[m] : Math.round((v[m - 1] + v[m]) / 2);
  };
  const rankOf = (pick: (c: CountryRow) => number, self: number) => {
    const sorted = [...countries].map(pick).sort((a, b) => b - a);
    return sorted.indexOf(self) + 1;
  };
  // Reshoring source note, resolved once through the route's three-way ml() helper
  // (was inlined three times as `lang === "en" ? detail_en : detail_es`, which pinned
  // PT to Spanish with no path to detail_pt).
  const reshoringDetail = ml(country.sources?.reshoring as unknown as ML, "detail", lang);
  return (
    <div className="border border-[var(--hairline)] bg-[var(--paper)] p-5">
      <div className="flex items-baseline justify-between gap-3 flex-wrap mb-1">
        <h3 className="text-xl md:text-2xl font-medium tracking-tight">
          <span className="font-mono text-[var(--ink-3)] text-base mr-2">{country.iso3}</span>
          {countryName(country.iso3, lang)}
        </h3>
        <div className="text-right">
          <div className="kicker text-[var(--ink-3)]">{t("routes-economia-agi.endowment")}</div>
          <div className="text-2xl font-mono text-[var(--accent)] tabular-nums leading-none">{score}</div>
        </div>
      </div>
      <p className="text-[13px] text-[var(--ink)] leading-relaxed mb-3 max-w-3xl">
        {ml(country as unknown as ML, "posture", lang)}
      </p>
      <p className="text-[12px] text-[var(--accent)] leading-relaxed mb-5 max-w-3xl border-l-2 border-[var(--accent)]/50 pl-3">
        <span className="kicker text-[var(--ink-3)] mr-2">{t("routes-economia-agi.binding_lever")}</span>
        {bindingInsight(country, t)}
      </p>

      {/* endowment bars */}
      <div className="grid sm:grid-cols-2 gap-x-8 gap-y-3 mb-3">
        {dims.map((d) => {
          const v = country.endowment[d.key] ?? 0;
          const rank = rankOf((c) => c.endowment[d.key] ?? 0, v);
          const median = medianOf((c) => c.endowment[d.key] ?? 0);
          const prov = (d as unknown as { provenance?: Provenance }).provenance;
          const method = prov?.method;
          const formula = method === "derived" ? ml(prov as unknown as ML, "formula", lang) : "";
          const cid = country.citations?.[d.key];
          const ext = country.sources?.[d.key];
          // ml() = three-way with ES fallback (same resolver the rest of this route
          // already uses). The old two-way ternary made detail_pt unreachable.
          const extDetail = ml(ext as unknown as ML, "detail", lang);
          return (
            <div key={d.key}>
              <div className="flex items-baseline justify-between gap-2 mb-1">
                <span
                  className="text-[13px] text-[var(--ink-2)] flex items-center gap-1.5"
                  title={formula || extDetail || ml(d, "blurb", lang)}
                >
                  {ml(d, "label", lang)}
                  {cid ? (
                    <SourceLink id={cid} cites={cites} />
                  ) : ext?.url ? (
                    <ExtSourceLink url={ext.url} label={ext.label} detail={extDetail} />
                  ) : (
                    <span
                      className="font-mono text-[8px] uppercase tracking-wider text-[var(--ink-3)] border border-[var(--hairline)] px-1 leading-[1.5]"
                      title={t("routes-economia-agi.frontier_estimate")}
                    >
                      est
                    </span>
                  )}
                </span>
                <span className="flex items-baseline gap-1.5">
                  <span
                    className="font-mono text-[9px] text-[var(--ink-3)] tabular-nums"
                    title={t("routes-economia-agi.rank_of", { rank, total: countries.length })}
                  >
                    #{rank}
                  </span>
                  <span className="font-mono text-xs text-[var(--ink-3)] tabular-nums">{v}</span>
                </span>
              </div>
              <div className="relative h-1.5 bg-[var(--hairline)]/60 overflow-hidden">
                <div className="h-full bg-[var(--accent)]" style={{ width: `${v}%` }} />
                <span
                  className="absolute top-0 bottom-0 w-px bg-[var(--ink)]/40"
                  style={{ left: `${median}%` }}
                  title={t("routes-economia-agi.regional_median", { median })}
                />
              </div>
            </div>
          );
        })}
      </div>
      <p className="text-[10px] text-[var(--ink-3)] mb-6 leading-relaxed">
        {t("routes-economia-agi.deeplink_note")}
      </p>

      {/* reshoring risk */}
      <div className="border-t border-[var(--hairline)] pt-4 mb-4">
        <div className="flex items-baseline justify-between gap-2 mb-1">
          <span className="text-[13px] text-[var(--bad)] flex items-center gap-1.5">
            {ml(reshoringDef, "label", lang)}
            <ExtSourceLink
              url={country.sources?.reshoring?.url}
              label={country.sources?.reshoring?.label}
              detail={reshoringDetail}
            />
          </span>
          <span className="flex items-baseline gap-1.5">
            <span
              className="font-mono text-[9px] text-[var(--ink-3)] tabular-nums"
              title={t("routes-economia-agi.exposure_rank")}
            >
              #{rankOf((c) => c.reshoring ?? 0, country.reshoring)}
            </span>
            <span className="font-mono text-xs text-[var(--bad)] tabular-nums">{country.reshoring}</span>
          </span>
        </div>
        <div className="h-1.5 bg-[var(--hairline)]/60 overflow-hidden">
          <div className="h-full bg-[var(--bad)]/70" style={{ width: `${country.reshoring}%` }} />
        </div>
        {reshoringDetail ? (
          <p className="text-[11px] text-[var(--ink-2)] mt-2 leading-relaxed max-w-2xl">
            {reshoringDetail}
          </p>
        ) : null}

        {country.reshoring_basket && country.reshoring_basket.length > 0 ? (
          <div className="mt-3">
            <div className="kicker text-[var(--ink-3)] mb-1.5">
              {t("routes-economia-agi.export_basket")}
            </div>
            <div className="space-y-1">
              {country.reshoring_basket.map((b, i) => {
                const coef = b.erosion_coef ?? 0;
                const exposed = coef >= 0.4;
                // Unlike everything else in this payload, the UNSUFFIXED `sector` is the
                // ENGLISH Comtrade section name and `sector_es` is the translation — so
                // ml()/pickSuffixed would resolve backwards here. Explicit three-way:
                // PT prefers sector_pt, then the ES translation (far closer to PT than
                // raw English), then the raw label. Only _es exists today.
                const sector =
                  (lang === "en"
                    ? b.sector_en ?? b.sector
                    : lang === "pt"
                      ? b.sector_pt ?? b.sector_es ?? b.sector
                      : b.sector_es ?? b.sector) ?? "—";
                return (
                  <div key={i} className="flex items-center gap-2 text-[11px]">
                    <span className="text-[var(--ink-2)] flex-1 truncate" title={sector}>
                      {sector}
                    </span>
                    <span className="font-mono text-[var(--ink-3)] tabular-nums w-10 text-right">{b.share_pct}%</span>
                    <span
                      className="h-1.5 w-[64px] bg-[var(--hairline)]/40 overflow-hidden shrink-0"
                      title={t("routes-economia-agi.erosion_coef_title", { coef })}
                    >
                      <span
                        className={`block h-full ${exposed ? "bg-[var(--bad)]/70" : "bg-[var(--accent)]"}`}
                        style={{ width: `${Math.round(coef * 100)}%` }}
                      />
                    </span>
                  </div>
                );
              })}
            </div>
            <p className="text-[10px] text-[var(--ink-3)] mt-1.5 leading-relaxed max-w-2xl">
              {t("routes-economia-agi.basket_caption")}
            </p>
          </div>
        ) : null}

        <p className="text-[11px] text-[var(--ink-3)] mt-2 leading-relaxed max-w-2xl">
          {ml(reshoringDef, "blurb", lang)}
        </p>
      </div>

      {/* development trajectory */}
      {(() => {
        const series = getCompositeSeries(country.iso3);
        if (!series.length) return null;
        const d5 = getCompositeDelta5y(country.iso3);
        const last = series[series.length - 1];
        return (
          <div className="border-t border-[var(--hairline)] pt-4 mb-4">
            <div className="flex items-baseline justify-between gap-2 mb-2">
              <span className="kicker text-[var(--ink-3)]">
                {t("routes-economia-agi.trajectory_label")}
              </span>
              <span className={`font-mono text-xs tabular-nums ${d5 >= 0 ? "text-[var(--accent)]" : "text-[var(--bad)]"}`}>
                {d5 >= 0 ? "+" : ""}
                {d5} <span className="text-[var(--ink-3)]">{t("routes-economia-agi.delta_5y")}</span>
              </span>
            </div>
            <div className="flex items-center gap-3">
              <Sparkline
                data={series.map((p) => ({ year: p.year, value: p.score }))}
                width={220}
                height={40}
                color="var(--accent)"
                interactive
                ariaLabel={t("routes-economia-agi.sparkline_aria", { name: countryName(country.iso3, lang) })}
              />
              <div className="font-mono text-2xl text-[var(--ink)] tabular-nums leading-none">{last.score}</div>
            </div>
            <p className="text-[11px] text-[var(--ink-3)] mt-1.5 leading-relaxed max-w-2xl">
              {t("routes-economia-agi.trajectory_note")}
            </p>
          </div>
        );
      })()}

      {/* capital lever — own the stack */}
      {country.capital ? (
        <div className="border-t border-[var(--hairline)] pt-4">
          <div className="flex items-baseline justify-between gap-2 mb-2">
            <span className="kicker text-[var(--ink-3)] flex items-center gap-1.5">
              {t("routes-economia-agi.capital_lever_own_stack")}
              <ExtSourceLink url={country.capital.source_url} label={country.capital.source_label} />
            </span>
            <span className="font-mono text-xs text-[var(--accent)] tabular-nums">{country.capital.readiness}</span>
          </div>
          <div className="grid grid-cols-3 gap-3 mb-2">
            <Stat
              label={t("routes-economia-agi.capital_pension_swf")}
              value={fmtUsd((country.capital.pension_usd ?? 0) + (country.capital.swf_usd ?? 0))}
            />
            <Stat
              label={t("routes-economia-agi.capital_ai_exposure")}
              value={country.capital.ai_exposure_pct != null ? `${country.capital.ai_exposure_pct}%` : "—"}
            />
            <Stat
              label={t("routes-economia-agi.capital_ubc_pc")}
              value={country.capital.ubc_pc ? `$${country.capital.ubc_pc}` : "—"}
            />
          </div>
          <p className="text-[12px] text-[var(--ink-2)] leading-relaxed">
            {ml(country.capital as unknown as ML, "note", lang) || ml(country as unknown as ML, "capital_note", lang)}
          </p>
        </div>
      ) : (
        <div className="text-[13px]">
          <span className="kicker text-[var(--ink-3)] mr-2">
            {t("routes-economia-agi.capital_lever")}
          </span>
          <span className="text-[var(--ink-2)]">{ml(country as unknown as ML, "capital_note", lang)}</span>
        </div>
      )}

      {/* cross-links into the platform */}
      <div className="flex flex-wrap gap-x-4 gap-y-1 mt-4 pt-3 border-t border-[var(--hairline)] text-[12px]">
        <Link to="/soberania-computo" className="font-mono text-[var(--accent)] hover:underline">
          {t("routes-economia-agi.link_compute_sovereignty")}
        </Link>
        <Link to="/pilotos" className="font-mono text-[var(--accent)] hover:underline">
          {t("routes-economia-agi.link_bankable_pilots_arrow")}
        </Link>
        <Link to="/atlas" className="font-mono text-[var(--accent)] hover:underline">
          {t("routes-economia-agi.link_country_atlas")}
        </Link>
        <Link to="/personas" className="font-mono text-[var(--accent)] hover:underline">
          {t("routes-economia-agi.link_decision_makers")}
        </Link>
      </div>
    </div>
  );
}
