import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { PageShell } from "@/components/PageShell";
import { useLang, useT, type Lang } from "@/i18n/I18nProvider";
import { loadMetricsRegistry, metricTrust, trustGradeKey, type MetricsRegistry, type MetricRecord } from "@/lib/metrics";
import { MetricTrustBadge } from "@/components/MetricTrustBadge";
import { PARAMETERS } from "@/data/parameters";
import { paramName, pickLocalized } from "@/lib/localize-geo";

/**
 * /diccionario — the metrics catalog (semantic-layer browser), SOW Phase 0.2.
 *
 * Every cited indicator in one searchable, filterable data dictionary: what it
 * is, its unit + direction, source, country coverage, the pillars it feeds, and
 * (where authored) a methodology definition + source documentation link. This
 * is the "what data do you actually have" front door and the human-readable
 * face of the canonical metrics layer (public/data/metrics/registry.json).
 */

const DIR_GLYPH: Record<string, string> = { up: "▲", down: "▼", neutral: "■" };

// The A-D trust grade (thresholds, fills, i18n keys) now lives in lib/metrics +
// components/MetricTrustBadge, shared with the /mercados screener headers and
// the /explorar metric picker.

export function MetricsCatalogPage() {
  const { lang } = useLang();
  const t = useT();
  const refYear = new Date().getFullYear();
  const [reg, setReg] = useState<MetricsRegistry | null>(null);
  const [q, setQ] = useState("");
  const [pillar, setPillar] = useState("");
  const [source, setSource] = useState("");
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    loadMetricsRegistry().then((d) => { if (live) setReg(d); }).catch(() => {});
    return () => { live = false; };
  }, []);

  const rows = useMemo(() => {
    if (!reg) return [];
    const needle = q.trim().toLowerCase();
    return reg.metrics.filter((m) => {
      if (pillar && !m.pillars.includes(pillar)) return false;
      if (source && m.source !== source) return false;
      if (!needle) return true;
      return (
        m.label.toLowerCase().includes(needle) ||
        m.source.toLowerCase().includes(needle) ||
        m.id.includes(needle) ||
        m.pillars.some((p) => paramName(p, lang).toLowerCase().includes(needle))
      );
    });
  }, [reg, q, pillar, source, lang]);

  if (!reg) {
    return <PageShell crumb={t("routes-diccionario.crumb")} title={t("routes-diccionario.title")} width="full"><p className="kicker opacity-70">…</p></PageShell>;
  }

  return (
    <PageShell crumb={t("routes-diccionario.crumb")} title={t("routes-diccionario.title")} width="full">
      <p className="text-base opacity-80 max-w-[820px] mb-2">{t("routes-diccionario.intro")}</p>
      <p className="kicker text-xs opacity-60 mb-1">
        <strong className="text-[var(--color-accent)]">{reg.count}</strong> {t("routes-diccionario.metrics")} · {reg.sources.length} {t("routes-diccionario.sources")} · {reg.countries} {t("routes-diccionario.countries")}
      </p>
      <p className="kicker text-[11px] opacity-45 mb-5">{t("routes-diccionario.trust_note")}</p>

      <div className="flex flex-wrap items-center gap-2 mb-4 pb-4 border-b border-[var(--hairline)]">
        <input
          value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("routes-diccionario.search")}
          className="flex-1 min-w-[220px] bg-transparent border border-[var(--hairline)] rounded px-3 py-1.5 text-sm outline-none focus:border-[var(--color-accent)]"
        />
        <select value={pillar} onChange={(e) => setPillar(e.target.value)} className="bg-transparent border border-[var(--hairline)] rounded px-2 py-1.5 text-sm">
          <option value="">{t("routes-diccionario.all_pillars")}</option>
          {PARAMETERS.map((p) => <option key={p.slug} value={p.slug}>{paramName(p.slug, lang)}</option>)}
        </select>
        <select value={source} onChange={(e) => setSource(e.target.value)} className="bg-transparent border border-[var(--hairline)] rounded px-2 py-1.5 text-sm max-w-[220px]">
          <option value="">{t("routes-diccionario.all_sources")}</option>
          {reg.sources.map((s) => <option key={s.source} value={s.source}>{s.source} ({s.metrics})</option>)}
        </select>
        <span className="kicker text-xs opacity-60 ml-auto">{t("routes-diccionario.showing")} {rows.length}</span>
      </div>

      {rows.length === 0 ? (
        <p className="kicker opacity-60 py-8">{t("routes-diccionario.none")}</p>
      ) : (
        <div className="overflow-x-auto -mx-6 px-6">
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="border-b border-[var(--hairline)] text-left">
                <th className="py-2 pr-3 font-semibold">{t("routes-diccionario.metric")}</th>
                <th className="py-2 px-2 font-semibold">{t("routes-diccionario.unit")}</th>
                <th className="py-2 px-2 font-semibold text-center" title={t("routes-diccionario.coverage")}>{t("routes-diccionario.dir")}</th>
                <th className="py-2 px-2 font-semibold">{t("routes-diccionario.pillar")}</th>
                <th className="py-2 px-2 font-semibold">{t("routes-diccionario.source")}</th>
                <th className="py-2 px-2 font-semibold text-center">{t("routes-diccionario.trust")}</th>
                <th className="py-2 pl-2 font-semibold text-right">{t("routes-diccionario.cov")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((m) => (
                <MetricRow key={m.id} m={m} lang={lang} refYear={refYear} open={open === m.id} onToggle={() => setOpen(open === m.id ? null : m.id)} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </PageShell>
  );
}

function MetricRow({ m, lang, refYear, open, onToggle }: {
  m: MetricRecord; lang: Lang; refYear: number; open: boolean; onToggle: () => void;
}) {
  const t = useT();
  // Metric label/unit/definition carry _en/_pt (baked from the i18n overlay +
  // indicator-registry); pickLocalized returns the ES base when a translation is absent.
  const locLabel = pickLocalized(m, "label", lang);
  const locUnit = pickLocalized(m, "unit", lang);
  const locDefinition = pickLocalized(m, "definition", lang);
  const dirTitle = m.good_direction === "up" ? t("routes-diccionario.dir_up") : m.good_direction === "down" ? t("routes-diccionario.dir_down") : t("routes-diccionario.dir_neutral");
  const trust = metricTrust(m, refYear);
  const trustTitle = `${t(trustGradeKey(trust.grade))} · ${t("routes-diccionario.coverage")} ${m.coverage}/25${m.vintage_latest ? ` · ${m.vintage_latest}` : ""}`;
  return (
    <>
      <tr
        className="border-b border-[var(--hairline)]/40 hover:bg-[var(--hairline)]/10 cursor-pointer align-top"
        onClick={onToggle}
      >
        <td className="py-1.5 pr-3">
          <span className="opacity-40 mr-1">{open ? "▾" : "▸"}</span>{locLabel}
          <span className="kicker text-[10px] opacity-35 ml-1.5 font-mono">{m.id}</span>
        </td>
        <td className="py-1.5 px-2 opacity-70">{locUnit || "—"}</td>
        <td className="py-1.5 px-2 text-center" title={dirTitle}>
          <span className={m.good_direction === "up" ? "text-[var(--good)]" : m.good_direction === "down" ? "text-[var(--bad)]" : "opacity-40"}>
            {DIR_GLYPH[m.good_direction]}
          </span>
        </td>
        <td className="py-1.5 px-2 opacity-70">{paramName(m.primary_pillar, lang)}</td>
        <td className="py-1.5 px-2 opacity-70">{m.source}</td>
        <td className="py-1.5 px-2 text-center">
          <MetricTrustBadge trust={trust} title={trustTitle} />
        </td>
        <td className="py-1.5 pl-2 text-right font-mono tabular-nums opacity-70">{m.coverage}/25</td>
      </tr>
      {open && (
        <tr className="bg-[var(--hairline)]/10 border-b border-[var(--hairline)]/40">
          <td colSpan={7} className="py-3 px-3">
            {locDefinition && <p className="text-sm opacity-80 max-w-[820px] mb-2">{locDefinition}</p>}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs kicker">
              <span>{t("routes-diccionario.appears")}: {m.pillars.map((p) => paramName(p, lang)).join(" · ")}</span>
              {m.vintage_latest && <span className="opacity-60">@{m.vintage_latest}</span>}
              {m.wb_code && <span className="font-mono opacity-60">{m.wb_code}</span>}
              {m.doc_url && (
                <a href={m.doc_url} target="_blank" rel="noopener noreferrer" className="text-[var(--color-accent)] hover:underline" onClick={(e) => e.stopPropagation()}>
                  {t("routes-diccionario.doc")}
                </a>
              )}
            </div>
          </td>
        </tr>
      )}
    </>
  );
}
