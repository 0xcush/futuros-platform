import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { ComposedChart, Area, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts";
import { PageShell } from "@/components/PageShell";
import { COUNTRIES } from "@/data/geographies";
import { useLang, useT } from "@/i18n/I18nProvider";
import { countryName } from "@/lib/localize-geo";

/**
 * /incertidumbre — uncertainty bands (SOW Phase 2.1).
 *
 * Genuine measurement uncertainty, not a point pretending to be precise: the
 * V-Dem democracy indices rendered with their model credible interval
 * (codelow–codehigh) as a shaded band around the estimate. Out-transparencying
 * the incumbents' false-precision scores. Data: public/data/uncertainty/vdem-ci.json.
 */

interface Metric { id: string; col: string; label_es: string; label_en: string; label_pt?: string }
interface Doc { generated_at: string; source: string; source_url: string; note: string; metrics: Metric[]; countries: string[]; data: Record<string, Record<string, [number, number, number, number][]>> }

const DEFAULT_C = ["ARG", "BRA", "CHL", "MEX", "URY", "VEN"];

// PT labels for the three V-Dem indices (vdem-ci.json carries only label_es/label_en;
// keep PT users on native copy instead of falling back to Spanish).
const METRIC_PT: Record<string, string> = {
  vdem_electoral_democracy: "Democracia eleitoral (poliarquia)",
  vdem_liberal_democracy: "Democracia liberal",
  vdem_rule_of_law: "Estado de direito (V-Dem)",
};
const metricLabel = (m: Metric, lang: string): string =>
  lang === "en" ? m.label_en : lang === "pt" ? (m.label_pt ?? METRIC_PT[m.id] ?? m.label_es) : m.label_es;

export function IncertidumbrePage() {
  const { lang } = useLang();
  const t = useT();
  const search = useSearch({ strict: false }) as Record<string, string | undefined>;
  const navigate = useNavigate();
  const [doc, setDoc] = useState<Doc | null>(null);

  useEffect(() => {
    let live = true;
    fetch("/data/uncertainty/vdem-ci.json").then((r) => r.json()).then((d: Doc) => { if (live) setDoc(d); }).catch(() => {});
    return () => { live = false; };
  }, []);

  const metricId = doc && doc.metrics.some((m) => m.id === search.m) ? search.m! : (doc?.metrics[0]?.id ?? "");
  const isos = useMemo(() => {
    const raw = (search.c ?? "").split(",").filter(Boolean);
    return raw.length ? raw : DEFAULT_C;
  }, [search.c]);

  function setP(p: Record<string, string | undefined>) {
    navigate({ to: "/incertidumbre", search: (prev: any) => ({ ...prev, ...p }), replace: true });
  }
  const toggle = (iso: string) => {
    const next = isos.includes(iso) ? isos.filter((x) => x !== iso) : [...isos, iso];
    setP({ c: next.join(",") || undefined });
  };

  if (!doc) return <PageShell crumb={t("routes-incertidumbre.crumb")} title={t("routes-incertidumbre.title")} width="wide"><p className="kicker opacity-70">…</p></PageShell>;
  const metric = doc.metrics.find((m) => m.id === metricId)!;
  const label = metricLabel(metric, lang);

  return (
    <PageShell crumb={t("routes-incertidumbre.crumb")} title={t("routes-incertidumbre.title")} width="wide">
      <p className="text-base opacity-80 max-w-[820px] mb-4">{t("routes-incertidumbre.intro")}</p>

      <div className="flex flex-wrap items-center gap-3 mb-3">
        <label className="flex items-center gap-2 text-sm"><span className="kicker">{t("routes-incertidumbre.metric")}</span>
          <select value={metricId} onChange={(e) => setP({ m: e.target.value })} className="bg-transparent border border-[var(--hairline)] rounded px-2 py-1 text-sm">
            {doc.metrics.map((m) => <option key={m.id} value={m.id}>{metricLabel(m, lang)}</option>)}
          </select>
        </label>
        <a href={doc.source_url} target="_blank" rel="noopener noreferrer" className="text-xs text-[var(--color-accent)] hover:underline">{doc.source} {t("routes-incertidumbre.source")}</a>
      </div>

      {/* country chips */}
      <div className="flex flex-wrap items-center gap-1.5 mb-5">
        {[...COUNTRIES].filter((c) => doc.countries.includes(c.iso3)).sort((a, b) => countryName(a.iso3, lang).localeCompare(countryName(b.iso3, lang))).map((c) => {
          const on = isos.includes(c.iso3);
          return (
            <button key={c.iso3} onClick={() => toggle(c.iso3)}
              className={`text-[11px] px-2 py-0.5 rounded-full border ${on ? "bg-[var(--color-accent)]/20 border-[var(--color-accent)]" : "border-[var(--hairline)] opacity-55 hover:opacity-100"}`}>
              {countryName(c.iso3, lang)}
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {isos.filter((iso) => doc.data[metricId]?.[iso]).map((iso) => {
          const rows = doc.data[metricId][iso].map(([year, est, lo, hi]) => ({ year, est, range: [lo, hi] as [number, number] }));
          return (
            <div key={iso} className="border border-[var(--hairline)] rounded-lg p-3">
              <div className="text-sm font-semibold mb-2">{countryName(iso, lang)}</div>
              <div style={{ width: "100%", height: 200 }}>
                <ResponsiveContainer>
                  <ComposedChart data={rows} margin={{ top: 4, right: 8, bottom: 2, left: -16 }}>
                    <CartesianGrid strokeDasharray="2 4" stroke="var(--hairline)" />
                    <XAxis dataKey="year" tick={{ fontSize: 10, fill: "var(--ink)" }} />
                    <YAxis domain={[0, 1]} tick={{ fontSize: 10, fill: "var(--ink)" }} width={34} />
                    <Tooltip itemSorter={() => 0} contentStyle={{ background: "var(--bg)", border: "1px solid var(--hairline)", fontSize: 11 }}
                      formatter={(v: any, n: any) => n === "range" ? [`${(v as [number, number])[0]}–${(v as [number, number])[1]}`, t("routes-incertidumbre.band")] : [v, t("routes-incertidumbre.est")]} />
                    <Area type="monotone" dataKey="range" stroke="none" fill="var(--color-accent)" fillOpacity={0.18} isAnimationActive={false} />
                    <Line type="monotone" dataKey="est" stroke="var(--color-accent)" strokeWidth={2} dot={false} isAnimationActive={false} />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </div>
          );
        })}
      </div>

      <p className="kicker text-[10px] opacity-45 mt-8 max-w-[820px]">{label} · 0–1 · {doc.note}</p>
    </PageShell>
  );
}
