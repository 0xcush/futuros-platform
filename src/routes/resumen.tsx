import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useLang } from "@/i18n/I18nProvider";
import { paramName } from "@/lib/localize-geo";
import { pilotName } from "@/lib/pilot-i18n";

/**
 * /resumen — a one-page, print-optimized, URL-shareable executive brief.
 *
 * The artifact a minister's advisor forwards: regional coverage, the 10 axes,
 * the bankable-pilot portfolio at a glance, and the falsifiable-
 * foresight credibility line — all from existing public data, every figure
 * traceable via /metodologia. Chrome-free so it prints clean (Cmd/Ctrl-P →
 * save as PDF); `?lang=en` localizes. No new data, nothing imputed.
 */

interface Param { slug: string; name_es: string; name_en?: string; name_pt?: string }
interface Geo { iso_code: string; level: string }
interface PilotRow {
  slug: string; name_es: string; name_en?: string; name_pt?: string;
  pitch_es: string; parameter_primary: string;
  country_primary_iso3: string; readiness: number; capex_base_usd: number;
  maturity: string; real_or_designed: string; field_status: string;
}

// A pilot is "en campo" (fielded) when its referenced program is actually
// operating — not merely modeled on a real one (real_or_designed) nor still a
// design/idea. This matches the stat's "no solo diseño" framing.
const FIELDED = new Set(["piloting", "scaling", "scaled"]);

const USD = (n: number) =>
  n >= 1e9 ? `$${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `$${(n / 1e6).toFixed(0)}M`
  : n >= 1e3 ? `$${(n / 1e3).toFixed(0)}k` : `$${n.toFixed(0)}`;

const PRINT_CSS = `
@media print {
  .no-print { display: none !important; }
  .exec-brief { padding: 0 !important; }
  @page { margin: 14mm; }
  a { color: inherit !important; text-decoration: none !important; }
}`;

function useJson<T>(url: string): T | null {
  const [d, setD] = useState<T | null>(null);
  useEffect(() => { fetch(url).then((r) => (r.ok ? r.json() : null)).then(setD).catch(() => setD(null)); }, [url]);
  return d;
}

export function ResumenPage() {
  const { lang, t } = useLang();
  const params = useJson<Param[]>("/data/parameters.json");
  const geos = useJson<Geo[]>("/data/geographies.json");
  const cites = useJson<unknown[]>("/data/citations.json");
  const pilots = useJson<PilotRow[]>("/data/pilots/_index.json");
  const forecasts = useJson<{ count: number; forecasts: unknown[] }>("/data/pulse/forecasts.json");

  const portfolio = useMemo(() => {
    if (!pilots) return null;
    const capex = pilots.reduce((a, p) => a + (p.capex_base_usd || 0), 0);
    const countries = new Set(pilots.map((p) => p.country_primary_iso3));
    const inField = pilots.filter((p) => FIELDED.has(p.field_status)).length;
    const top = [...pilots].sort((a, b) => (b.readiness || 0) - (a.readiness || 0)).slice(0, 6);
    return { capex, countries: countries.size, inField, count: pilots.length, top };
  }, [pilots]);

  const countryCount = geos?.filter((g) => g.level === "country").length ?? 25;
  const citeCount = Array.isArray(cites) ? cites.length : 0;

  return (
    <main className="exec-brief min-h-[100svh] bg-bg text-ink px-6 md:px-10 py-8">
      <style>{PRINT_CSS}</style>
      <div className="max-w-[78ch] mx-auto">
        {/* toolbar — hidden in print */}
        <div className="no-print flex items-center justify-between mb-6">
          <Link to="/atlas" className="kicker text-ink-mute hover:text-ink">← atlas</Link>
          <div className="flex items-center gap-3">
            <a href={`?lang=${lang === "en" ? "es" : "en"}`} className="kicker text-ink-mute hover:text-ink">{lang === "en" ? "ES" : "EN"}</a>
            <button
              type="button"
              onClick={() => window.print()}
              className="font-mono text-[11px] px-3 py-1.5 border border-[var(--accent)] text-[var(--accent)] hover:bg-[var(--accent)]/10"
            >
              {t("routes-resumen.print_save_pdf")}
            </button>
          </div>
        </div>

        {/* masthead */}
        <header className="border-b-2 border-[var(--ink)] pb-3 mb-6">
          <div className="flex items-baseline justify-between">
            <span className="font-mono text-[var(--accent)] text-[13px] tracking-[0.22em] uppercase">Futuros</span>
            <span className="kicker text-ink-dim">{t("routes-resumen.executive_brief")}</span>
          </div>
          <h1 className="text-2xl md:text-3xl font-medium tracking-tight mt-2">
            {t("routes-resumen.hero_title")}
          </h1>
        </header>

        {/* coverage band */}
        <section className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6">
          <Stat k={String(countryCount)} l={t("routes-resumen.stat_countries")} accent />
          <Stat k={String(params?.length ?? 10)} l={t("routes-resumen.stat_dimensions")} />
          <Stat k={citeCount.toLocaleString(lang)} l={t("routes-resumen.stat_cited_sources")} />
          <Stat k={portfolio ? String(portfolio.count) : "…"} l={t("routes-resumen.stat_bankable_pilots")} accent />
        </section>

        <p className="text-[13px] text-ink-mute leading-relaxed mb-6">
          {t("routes-resumen.traceability_note")}
        </p>

        {/* axes */}
        <section className="mb-6">
          <h2 className="kicker text-ink-dim mb-2">{t("routes-resumen.dimensions_heading")}</h2>
          <div className="flex flex-wrap gap-1.5">
            {(params ?? []).map((p) => (
              <span key={p.slug} className="font-mono text-[11px] px-2 py-1 border border-[var(--hairline)]">
                {/* EN/PT off the axis registry; ES keeps the baked source label. */}
                {lang === "es" ? p.name_es : paramName(p.slug, lang) || p.name_es}
              </span>
            ))}
          </div>
        </section>

        {/* pilot portfolio */}
        {portfolio && (
          <section className="mb-6">
            <h2 className="kicker text-ink-dim mb-2">{t("routes-resumen.portfolio_heading")}</h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-3">
              <Stat k={USD(portfolio.capex)} l={t("routes-resumen.stat_aggregate_capex")} mono />
              <Stat k={String(portfolio.countries)} l={t("routes-resumen.stat_countries_with_pilot")} mono />
              <Stat k={String(portfolio.inField)} l={t("routes-resumen.stat_in_field")} mono />
              <Stat k={String(portfolio.count)} l={t("routes-resumen.stat_total_pilots")} mono />
            </div>
            <table className="w-full text-[12px] border-collapse">
              <thead>
                <tr className="text-left text-ink-dim">
                  <th className="font-mono font-normal uppercase tracking-wider text-[10px] py-1 border-b border-[var(--hairline)]">{t("routes-resumen.th_pilot")}</th>
                  <th className="font-mono font-normal uppercase tracking-wider text-[10px] py-1 border-b border-[var(--hairline)]">{t("routes-resumen.th_country")}</th>
                  <th className="font-mono font-normal uppercase tracking-wider text-[10px] py-1 border-b border-[var(--hairline)] text-right">capex</th>
                  <th className="font-mono font-normal uppercase tracking-wider text-[10px] py-1 border-b border-[var(--hairline)] text-right">{t("routes-resumen.th_readiness")}</th>
                </tr>
              </thead>
              <tbody>
                {portfolio.top.map((p) => (
                  <tr key={p.slug} className="border-b border-[var(--hairline)]/50">
                    <td className="py-1.5 pr-2">{pilotName(p, lang)}</td>
                    <td className="py-1.5 pr-2 font-mono text-ink-mute">{p.country_primary_iso3}</td>
                    <td className="py-1.5 pl-2 font-mono text-right tabular-nums">{USD(p.capex_base_usd || 0)}</td>
                    <td className="py-1.5 pl-2 font-mono text-right tabular-nums" style={{ color: p.readiness >= 70 ? "var(--accent)" : "var(--ink-2)" }}>{p.readiness ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="kicker text-ink-dim mt-1">{t("routes-resumen.portfolio_footnote")}</p>
          </section>
        )}

        {/* foresight credibility */}
        {forecasts && (
          <section className="mb-6">
            <h2 className="kicker text-ink-dim mb-2">{t("routes-resumen.foresight_heading")}</h2>
            <p className="text-[13px] text-ink-mute leading-relaxed">
              {t("routes-resumen.foresight_note", { count: forecasts.count })}
            </p>
          </section>
        )}

        {/* footer */}
        <footer className="border-t border-[var(--ink)] pt-3 mt-8 flex items-baseline justify-between text-[11px] text-ink-dim">
          <span className="font-mono">futuros.xyz</span>
          <span className="kicker">
            <Link to="/metodologia" className="hover:text-ink">/metodologia</Link>
            <span className="mx-2">·</span>
            {/* plain anchor: /datos-abiertos ships on the public-API branch */}
            <a href="/datos-abiertos" className="hover:text-ink">/datos-abiertos</a>
          </span>
        </footer>
      </div>
    </main>
  );
}

function Stat({ k, l, mono, accent }: { k: string; l: string; mono?: boolean; accent?: boolean }) {
  return (
    <div className="panel-soft p-3">
      <div className={`${mono || accent ? "font-mono tabular-nums" : ""} text-xl ${accent ? "text-[var(--accent)]" : "text-ink"}`}>{k}</div>
      <div className="kicker text-ink-dim mt-0.5">{l}</div>
    </div>
  );
}
