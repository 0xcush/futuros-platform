import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { PageShell } from "@/components/PageShell";
import { useLang, useT } from "@/i18n/I18nProvider";
import { loadMetricsRegistry, type MetricsRegistry, type MetricRecord } from "@/lib/metrics";
import { sourceFor, type SourceMeta } from "@/lib/source-registry";
import { paramName } from "@/lib/localize-geo";
import { STALE_AFTER_YEARS } from "@/lib/vintage";

/**
 * /linaje — provenance & data-health surface (SOW Phase 2.2).
 *
 * "Where did this number come from?" answerable for every metric: the full
 * lineage chain Source → Retrieval → Transform → Citation → Figure, plus a
 * source-governance catalog and a regional data-health rollup. Lineage IS trust;
 * this is what makes the citations credible (the Unity-Catalog / Snowflake-Horizon
 * analog). Pure presentation of metadata already captured (metrics registry +
 * source-registry + refresh-meta + falsifications) — no new data.
 */

interface RefreshMeta { generated_at: string; total_indicators: number; indicators: Record<string, any> }
interface Falsification { citation_id: string; prior_value?: any; corrected_value?: any; date?: string; reason?: string }

const TIER_KEYS = ["primary", "secondary", "curated"];

function Stage({ n, label, children }: { n: number; label: string; children: React.ReactNode }) {
  return (
    <div className="flex-1 min-w-[160px] border border-[var(--hairline)] rounded-lg p-3 relative">
      <div className="kicker text-[10px] opacity-50 mb-1">{n}. {label}</div>
      <div className="text-sm">{children}</div>
    </div>
  );
}

export function LinajePage() {
  const { lang } = useLang();
  const t = useT();
  const tierLabel = (tier?: string) =>
    tier && TIER_KEYS.includes(tier) ? t(`routes-linaje.tier_${tier}`) : undefined;
  const licenseLabel = (lic: string) => t(`routes-linaje.license_${lic.replace(/-/g, "_")}`);
  const [reg, setReg] = useState<MetricsRegistry | null>(null);
  const [refresh, setRefresh] = useState<RefreshMeta | null>(null);
  const [fals, setFals] = useState<Falsification[]>([]);
  const [sel, setSel] = useState<string>("");
  const [q, setQ] = useState("");

  useEffect(() => {
    let live = true;
    loadMetricsRegistry().then((d) => { if (live) { setReg(d); setSel(d.metrics[0]?.id ?? ""); } }).catch(() => {});
    fetch("/data/refresh-meta.json").then((r) => r.json()).then((d) => { if (live) setRefresh(d); }).catch(() => {});
    fetch("/data/falsifications.json").then((r) => r.json()).then((d) => { if (live) setFals(Array.isArray(d) ? d : Array.isArray(d?.entries) ? d.entries : []); }).catch(() => {});
    return () => { live = false; };
  }, []);

  const filtered = useMemo(() => {
    if (!reg) return [];
    const n = q.trim().toLowerCase();
    return n ? reg.metrics.filter((m) => m.label.toLowerCase().includes(n) || m.id.includes(n) || m.source.toLowerCase().includes(n)) : reg.metrics;
  }, [reg, q]);

  if (!reg) return <PageShell crumb={t("routes-linaje.crumb")} title={t("routes-linaje.title")} width="wide"><p className="kicker opacity-70">…</p></PageShell>;

  const m: MetricRecord | undefined = reg.metrics.find((x) => x.id === sel);
  const sample = m ? `${m.citation_prefix}-bra-2024` : "";
  let meta: SourceMeta | undefined;
  try { meta = m ? sourceFor(sample) : undefined; } catch { meta = undefined; }
  const wbCode = m ? m.id.toUpperCase().replace(/_/g, ".") : "";
  const rmeta = refresh?.indicators?.[wbCode];
  const metricFals = m ? fals.filter((f) => (f.citation_id ?? "").startsWith(m.citation_prefix)) : [];

  return (
    <PageShell crumb={t("routes-linaje.crumb")} title={t("routes-linaje.title")} width="wide">
      <p className="text-base opacity-80 max-w-[820px] mb-3">{t("routes-linaje.intro")}</p>

      {/* health strip */}
      <div className="flex flex-wrap gap-x-6 gap-y-1 mb-5 pb-4 border-b border-[var(--hairline)] text-sm">
        <span><strong className="text-[var(--color-accent)]">{reg.count}</strong> {t("routes-linaje.metrics")}</span>
        <span><strong className="text-[var(--color-accent)]">{reg.sources.length}</strong> {t("routes-linaje.sources")}</span>
        <span><strong className="text-[var(--color-accent)]">{reg.countries}</strong> {t("routes-linaje.countries")}</span>
        <span><strong className="text-[var(--color-accent)]">{fals.length}</strong> {t("routes-linaje.corrections")}</span>
        {refresh && <span className="opacity-60">{t("routes-linaje.refreshed")}: {String(refresh.generated_at).slice(0, 10)}</span>}
      </div>

      {/* metric lineage explorer */}
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("routes-linaje.search")}
          className="min-w-[220px] bg-transparent border border-[var(--hairline)] rounded px-3 py-1.5 text-sm outline-none focus:border-[var(--color-accent)]" />
        <select value={sel} onChange={(e) => setSel(e.target.value)} className="flex-1 min-w-[260px] bg-transparent border border-[var(--hairline)] rounded px-2 py-1.5 text-sm">
          {filtered.slice(0, 500).map((x) => <option key={x.id} value={x.id}>{x.label} · {x.source}</option>)}
        </select>
      </div>

      {!m ? <p className="kicker opacity-60 py-6">{t("routes-linaje.pick")}</p> : (
        <>
          <div className="text-lg font-semibold mb-0.5">{m.label} <span className="kicker text-xs font-normal opacity-50">{m.unit}</span></div>
          <div className="kicker text-[11px] opacity-50 mb-3 font-mono">
            {m.id}
            {/* Mirror disclosure. Several metrics restate the
                SAME observation from a different publisher — Ecuador's 2014 R&D
                filing ships as a World Bank code, a UIS code and a CEPALSTAT
                code. Lineage is the one page that must not let three ids look
                like three independent sources. Rendered as a symbol + ids so it
                needs no dictionary key. */}
            {m.mirror_group && m.mirror_group.length > 1 && (
              <button
                type="button"
                onClick={() => setSel(m.mirror_of ?? m.mirror_group![0])}
                title={m.mirror_group.join(" = ")}
                className="ml-2 opacity-80 hover:opacity-100 underline decoration-dotted underline-offset-2"
              >
                = {m.mirror_group.filter((x) => x !== m.id).join(" = ")}
              </button>
            )}
          </div>

          {/* the chain */}
          <div className="flex flex-col lg:flex-row gap-2 items-stretch mb-4">
            <Stage n={1} label={t("routes-linaje.s_source")}>
              <div className="font-semibold">{meta?.acronym ?? m.source}</div>
              <div className="text-xs opacity-70 mt-0.5">{meta?.agency ?? m.source}</div>
              <div className="kicker text-[10px] opacity-55 mt-1">
                {meta ? tierLabel(meta.tier) : ""}{meta?.license ? ` · ${licenseLabel(meta.license)}` : ""}
              </div>
            </Stage>
            <div className="self-center opacity-30 hidden lg:block">→</div>
            <Stage n={2} label={t("routes-linaje.s_retrieval")}>
              <div className="text-xs">{t("routes-linaje.cadence")}: <span className="opacity-80">{meta?.cadence ?? (rmeta ? `${rmeta.cadence_months}m` : "—")}</span></div>
              {rmeta?.last_refreshed && <div className="text-xs mt-0.5">{t("routes-linaje.refreshed")}: <span className="opacity-80">{String(rmeta.last_refreshed).slice(0, 10)}</span></div>}
              {/* Median first, maximum second. `vintage_latest` alone read
                  "@2024" for a metric that is 2014 in twenty of its countries
                  — the panel-maximum blind spot. */}
              {m.vintage_latest && (
                <div
                  className="kicker text-[10px] opacity-55 mt-1"
                  title={`${t("routes-linaje.coverage")}: ${m.coverage}/25${
                    m.countries_breaking_vintage_rule ? ` · ${m.countries_breaking_vintage_rule} > ${STALE_AFTER_YEARS}y` : ""
                  }`}
                >
                  @{m.vintage_median ?? m.vintage_latest}
                  {m.vintage_median != null && m.vintage_median !== m.vintage_latest && (
                    <span className="opacity-70"> … {m.vintage_latest}</span>
                  )}
                </div>
              )}
            </Stage>
            <div className="self-center opacity-30 hidden lg:block">→</div>
            <Stage n={3} label={t("routes-linaje.s_transform")}>
              <div className="text-xs opacity-75">{t("routes-linaje.normalization")}</div>
              <div className="kicker text-[10px] opacity-55 mt-1">{t("routes-linaje.coverage")}: {m.coverage}/25</div>
            </Stage>
            <div className="self-center opacity-30 hidden lg:block">→</div>
            <Stage n={4} label={t("routes-linaje.s_citation")}>
              <div className="font-mono text-[11px] opacity-70 break-all">{m.citation_prefix}</div>
              {(meta?.url_root || m.doc_url) && (
                <a href={m.doc_url ?? meta!.url_root} target="_blank" rel="noopener noreferrer" className="text-[var(--color-accent)] hover:underline text-xs mt-1 inline-block">{t("routes-linaje.sourceRecord")}</a>
              )}
            </Stage>
            <div className="self-center opacity-30 hidden lg:block">→</div>
            <Stage n={5} label={t("routes-linaje.s_figure")}>
              <div className="text-xs opacity-75">{t("routes-linaje.appears")}: {m.pillars.map((p) => paramName(p, lang)).join(", ")}</div>
              <Link to="/explorar" search={{ m: m.id, view: "trend" } as any} className="text-[var(--color-accent)] hover:underline text-xs mt-1 inline-block">{t("routes-linaje.explore")}</Link>
            </Stage>
          </div>

          {meta?.methodology && (
            <div className="mb-4">
              <div className="kicker text-[10px] opacity-50 mb-1">{t("routes-linaje.methodology")}</div>
              <p className="text-sm opacity-80 max-w-[820px]">{meta.methodology}</p>
            </div>
          )}

          <div className="mb-8">
            <div className="kicker text-[10px] opacity-50 mb-1">{t("routes-linaje.corrLog")} ({metricFals.length})</div>
            {metricFals.length === 0 ? <p className="text-xs opacity-50">{t("routes-linaje.noCorr")}</p> : (
              <ul className="text-xs space-y-1">
                {metricFals.slice(0, 8).map((f, i) => (
                  <li key={i} className="opacity-75">
                    <span className="font-mono opacity-60">{f.date ?? ""}</span> {f.prior_value != null && <>{String(f.prior_value)} → <strong>{String(f.corrected_value)}</strong> · </>}{f.reason ?? ""}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}

      {/* source catalog */}
      <h2 className="text-lg font-semibold mb-2">{t("routes-linaje.catalog")}</h2>
      <div className="overflow-x-auto -mx-6 px-6">
        <table className="text-sm border-collapse min-w-full">
          <thead><tr className="border-b border-[var(--hairline)] text-left">
            <th className="py-2 pr-3 font-semibold">{t("routes-linaje.source")}</th>
            <th className="py-2 px-2 font-semibold">{t("routes-linaje.jurisdiction")}</th>
            <th className="py-2 px-2 font-semibold">{t("routes-linaje.tier")}</th>
            <th className="py-2 pl-2 font-semibold text-right">{t("routes-linaje.nmetrics")}</th>
          </tr></thead>
          <tbody>
            {reg.sources.map((s) => {
              let sm: SourceMeta | undefined;
              const proto = reg.metrics.find((x) => x.source === s.source);
              try { sm = proto ? sourceFor(`${proto.citation_prefix}-bra-2024`) : undefined; } catch { sm = undefined; }
              return (
                <tr key={s.source} className="border-b border-[var(--hairline)]/40 hover:bg-[var(--hairline)]/10">
                  <td className="py-1.5 pr-3">{s.source}</td>
                  <td className="py-1.5 px-2 opacity-70">{sm?.jurisdiction ?? "—"}</td>
                  <td className="py-1.5 px-2 opacity-70">{sm ? tierLabel(sm.tier) : "—"}</td>
                  <td className="py-1.5 pl-2 text-right font-mono tabular-nums opacity-70">{s.metrics}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="kicker text-[10px] opacity-45 mt-6 max-w-[820px]">{t("routes-linaje.healthNote")}</p>
    </PageShell>
  );
}
