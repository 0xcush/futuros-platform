import { useEffect, useMemo, useState } from "react";
import { countryByIso } from "@/data/geographies";
import { MiniLineChart } from "@/components/MiniLineChart";
import { Traced } from "@/components/Traced";
import { scoreTone } from "@/lib/democracy-index";
import { useLang, useT } from "@/i18n/I18nProvider";

// ── types + loader (Heritage Index of Economic Freedom) ──────────────────

interface EFFactor { label_es: string; value: number; delta: number | null }
interface EFBucket { label_es: string; blurb_es: string; score: number | null }
interface EFGeo {
  overall: number | null;
  overall_series: { year: number; score: number }[];
  overall_delta_5y: number | null;
  rank_world: number | null;
  year: number;
  source_url: string;
  buckets: Record<string, EFBucket>;
  factors: Record<string, EFFactor>;
}
export interface EconomicFreedomData {
  generated_at: string;
  method: string;
  buckets: { key: string; label_es: string; blurb_es: string; factors: string[] }[];
  factors: { key: string; label_es: string }[];
  regional: { overall_median: number | null; best: string | null; worst: string | null; n_scored: number };
  geographies: Record<string, EFGeo>;
}

let _ef: EconomicFreedomData | null = null;
export function useEconomicFreedom(): EconomicFreedomData | null {
  const [ef, setEf] = useState<EconomicFreedomData | null>(_ef);
  useEffect(() => {
    if (_ef) { setEf(_ef); return; }
    fetch("/data/democracy/economic-freedom.json")
      .then((r) => r.json())
      .then((d: EconomicFreedomData) => { _ef = d; setEf(d); })
      .catch(() => setEf(null));
  }, []);
  return ef;
}

function Delta({ d }: { d: number | null }) {
  if (d == null) return <span className="text-[var(--ink-3)] font-mono text-[11px]">—</span>;
  const color = d > 0.5 ? "var(--good)" : d < -0.5 ? "var(--bad)" : "var(--ink-2)";
  return (
    <span className="font-mono text-[11px]" style={{ color }}>
      {d > 0 ? "+" : ""}
      {d.toFixed(1)}
    </span>
  );
}

// ── country detail panel ─────────────────────────────────────────────────

// Heritage economic-freedom bucket + factor labels localized off the ES source data
// (economic-freedom.json ships label_es only), keyed by the stable bucket/factor keys.
const EF_BUCKET_EN: Record<string, string> = {
  propiedad_estado_derecho: "Property rights & economic rule of law",
  libertad_monetaria_financiera: "Monetary & financial freedom",
  apertura_mercado: "Market & business openness",
};
const EF_BUCKET_PT: Record<string, string> = {
  propiedad_estado_derecho: "Direitos de propriedade e Estado de direito econômico",
  libertad_monetaria_financiera: "Liberdade monetária e financeira",
  apertura_mercado: "Abertura de mercado e empresa",
};
const EF_FACTOR_EN: Record<string, string> = {
  property_rights: "Property rights",
  judicial_effectiveness: "Judicial effectiveness",
  government_integrity: "Government integrity",
  monetary_freedom: "Monetary freedom",
  financial_freedom: "Financial freedom",
  investment_freedom: "Investment freedom",
  business_freedom: "Business freedom",
  trade_freedom: "Trade freedom",
  labor_freedom: "Labor freedom",
};
const EF_FACTOR_PT: Record<string, string> = {
  property_rights: "Direitos de propriedade",
  judicial_effectiveness: "Eficácia judicial",
  government_integrity: "Integridade do governo",
  monetary_freedom: "Liberdade monetária",
  financial_freedom: "Liberdade financeira",
  investment_freedom: "Liberdade de investimento",
  business_freedom: "Liberdade de empresa",
  trade_freedom: "Liberdade comercial",
  labor_freedom: "Liberdade laboral",
};

export function EconomicFreedomPanel({ iso, data }: { iso: string; data: EconomicFreedomData | null }) {
  const t = useT();
  const { lang } = useLang();
  const bucketLabel = (key: string, label_es: string) =>
    lang === "en" ? (EF_BUCKET_EN[key] ?? label_es) : lang === "pt" ? (EF_BUCKET_PT[key] ?? label_es) : label_es;
  const factorLabel = (key: string, label_es: string) =>
    lang === "en" ? (EF_FACTOR_EN[key] ?? label_es) : lang === "pt" ? (EF_FACTOR_PT[key] ?? label_es) : label_es;
  const g = data?.geographies[iso];
  return (
    <div className="mt-4 border border-[var(--hairline)] rounded-lg p-4">
      <div className="flex items-baseline justify-between gap-2 mb-1">
        <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--warn)]">
          {t("components-democracy-EconomicFreedom.panel_eyebrow")}
        </span>
        {g && (
          <a
            href={g.source_url}
            target="_blank"
            rel="noopener noreferrer"
            className="font-mono text-[10px] uppercase tracking-wider text-[var(--accent)] hover:underline"
          >
            {t("components-democracy-EconomicFreedom.ief_link", { year: g.year })}
          </a>
        )}
      </div>
      <p className="text-[11px] text-[var(--ink-3)] mb-3 max-w-2xl">
        {t("components-democracy-EconomicFreedom.panel_description")}
      </p>
      {!data ? (
        <div className="text-[var(--ink-3)] text-[12px] animate-pulse">{t("components-democracy-EconomicFreedom.loading")}</div>
      ) : !g ? (
        <div className="text-[12px] text-[var(--ink-3)]">{t("components-democracy-EconomicFreedom.no_data")}</div>
      ) : (
        <>
          <div className="flex flex-wrap items-end gap-6 mb-4">
            <div>
              <div className="text-3xl font-extralight tabular-nums" style={{ color: scoreTone(g.overall) }}>
                <Traced value={g.overall ?? 0} geography={iso} year={g.year} cite={`heritage-overall-${iso.toLowerCase()}-${g.year}`} label={t("components-democracy-EconomicFreedom.traced_overall_label")} />
              </div>
              <div className="font-mono text-[10px] text-[var(--ink-3)]">
                {t("components-democracy-EconomicFreedom.metric_label")}{g.rank_world ? t("components-democracy-EconomicFreedom.rank_world", { rank: g.rank_world }) : ""} {t("components-democracy-EconomicFreedom.delta_5y_label")}{" "}
                <Delta d={g.overall_delta_5y} />
              </div>
            </div>
            {g.overall_series.length > 1 && (
              <MiniLineChart values={g.overall_series} width={180} height={38} color={scoreTone(g.overall)} ariaLabel={t("components-democracy-EconomicFreedom.chart_aria")} />
            )}
          </div>
          <div className="grid md:grid-cols-3 gap-3">
            {data.buckets.map((b) => {
              const bk = g.buckets[b.key];
              const isMonetary = b.key === "libertad_monetaria_financiera";
              return (
                <div
                  key={b.key}
                  className="border rounded-md p-3"
                  style={{ borderColor: isMonetary ? "var(--warn)" : "var(--hairline)", backgroundColor: isMonetary ? "var(--warn-soft)" : "transparent" }}
                >
                  <div className="flex items-baseline justify-between gap-2 mb-1.5">
                    <span className="text-[12px] text-[var(--ink)] leading-snug">{bucketLabel(b.key, b.label_es)}</span>
                    <span className="text-lg font-light tabular-nums" style={{ color: scoreTone(bk?.score ?? null) }}>
                      {bk?.score ?? "—"}
                    </span>
                  </div>
                  <div className="space-y-1">
                    {b.factors.map((fk) => {
                      const f = g.factors[fk];
                      if (!f) return null;
                      return (
                        <div key={fk} className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="text-[var(--ink-2)] truncate">{factorLabel(fk, f.label_es)}</span>
                          <span className="tabular-nums" style={{ color: scoreTone(f.value) }}>
                            <Traced value={f.value} geography={iso} year={g.year} cite={`heritage-${fk}-${iso.toLowerCase()}-${g.year}`} label={factorLabel(fk, f.label_es)} />
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

// ── ranking view ─────────────────────────────────────────────────────────

export function EconomicFreedomRanking({
  data,
  onOpen,
}: {
  data: EconomicFreedomData | null;
  onOpen: (iso: string) => void;
}) {
  const t = useT();
  const [sort, setSort] = useState<string>("overall");
  const rows = useMemo(() => {
    if (!data) return [];
    const geos = Object.keys(data.geographies).filter((g) => data.geographies[g].overall != null);
    const val = (g: string) =>
      sort === "overall" ? data.geographies[g].overall ?? -1 : data.geographies[g].buckets[sort]?.score ?? -1;
    return geos.sort((a, b) => val(b) - val(a));
  }, [data, sort]);

  if (!data) return <div className="text-[var(--ink-3)] text-sm animate-pulse">{t("components-democracy-EconomicFreedom.loading")}</div>;

  const th = (key: string, label: string) => (
    <button
      onClick={() => setSort(key)}
      className={`font-mono text-[10px] uppercase tracking-[0.14em] transition-colors ${sort === key ? "text-[var(--accent)]" : "text-[var(--ink-3)] hover:text-[var(--ink)]"}`}
    >
      {label}
      {sort === key ? " ↓" : ""}
    </button>
  );

  return (
    <div>
      <p className="text-[13px] text-[var(--ink-2)] max-w-2xl mb-5 leading-relaxed">
        {t("components-democracy-EconomicFreedom.ranking_description")}
      </p>
      <div className="overflow-x-auto -mx-6 px-6">
        <table className="w-full min-w-[760px] border-collapse">
          <thead>
            <tr className="border-b border-[var(--hairline)]">
              <th className="text-left py-2 pr-3 w-8 font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)]">#</th>
              <th className="text-left py-2 pr-3 font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)]">{t("components-democracy-EconomicFreedom.col_country")}</th>
              <th className="text-left py-2 px-3">{th("overall", t("components-democracy-EconomicFreedom.col_overall"))}</th>
              <th className="text-right py-2 px-3 hidden md:table-cell">{th("propiedad_estado_derecho", t("components-democracy-EconomicFreedom.col_property"))}</th>
              <th className="text-right py-2 px-3">{th("libertad_monetaria_financiera", t("components-democracy-EconomicFreedom.col_monetary"))}</th>
              <th className="text-right py-2 px-3 hidden lg:table-cell">{th("apertura_mercado", t("components-democracy-EconomicFreedom.col_market"))}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((iso, i) => {
              const g = data.geographies[iso];
              return (
                <tr
                  key={iso}
                  onClick={() => onOpen(iso)}
                  className="border-b border-[var(--hairline-2)] cursor-pointer hover:bg-[var(--bg-soft)] transition-colors"
                >
                  <td className="py-2.5 pr-3 font-mono text-[11px] text-[var(--ink-3)] tabular-nums">{i + 1}</td>
                  <td className="py-2.5 pr-3 text-[var(--ink)] text-sm">
                    {countryByIso(iso)?.name ?? iso}
                    {g.rank_world && <span className="ml-2 font-mono text-[10px] text-[var(--ink-3)]">#{g.rank_world} 🌐</span>}
                  </td>
                  <td className="py-2.5 px-3 tabular-nums text-sm" style={{ color: scoreTone(g.overall) }}>{g.overall}</td>
                  <td className="py-2.5 px-3 text-right tabular-nums text-[13px] hidden md:table-cell" style={{ color: scoreTone(g.buckets.propiedad_estado_derecho?.score ?? null) }}>
                    {g.buckets.propiedad_estado_derecho?.score ?? "—"}
                  </td>
                  <td className="py-2.5 px-3 text-right tabular-nums text-[13px]" style={{ color: scoreTone(g.buckets.libertad_monetaria_financiera?.score ?? null) }}>
                    {g.buckets.libertad_monetaria_financiera?.score ?? "—"}
                  </td>
                  <td className="py-2.5 px-3 text-right tabular-nums text-[13px] hidden lg:table-cell" style={{ color: scoreTone(g.buckets.apertura_mercado?.score ?? null) }}>
                    {g.buckets.apertura_mercado?.score ?? "—"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
