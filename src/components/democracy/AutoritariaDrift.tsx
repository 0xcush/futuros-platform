import { useEffect, useMemo, useState } from "react";
import { countryByIso } from "@/data/geographies";
import { Traced } from "@/components/Traced";
import { scoreTone } from "@/lib/democracy-index";
import { useLang, useT } from "@/i18n/I18nProvider";

interface DriftPillar { id: string; label_es: string; label_en?: string; score_now: number; score_past: number; drift: number }
interface DriftRow {
  iso: string; name_es: string; year_now: number; year_past: number;
  pillars: DriftPillar[]; composite_now: number; composite_past: number; composite_drift: number;
  worst_pillar: string; tyranny_risk: number;
}
interface DriftData {
  title_es: string; method: string; drift_window_years: number; latest_year: number;
  pillars: { id: string; label_es: string; label_en?: string }[]; rows: DriftRow[];
}

// PT labels for the three fixed freedom pillars (V-Dem drift data carries only
// label_es/label_en; keep PT users on native copy rather than falling back to ES).
const PILLAR_PT: Record<string, string> = {
  electoral_competition: "Competição eleitoral",
  freedom_of_dissent: "Liberdade de dissidência",
  institutional_accountability: "Prestação de contas institucional",
};

let _drift: DriftData | null = null;
export function useDrift(): DriftData | null {
  const [d, setD] = useState<DriftData | null>(_drift);
  useEffect(() => {
    if (_drift) { setD(_drift); return; }
    fetch("/data/democracy/authoritarian-drift.json").then((r) => r.json()).then((j) => { _drift = j; setD(j); }).catch(() => setD(null));
  }, []);
  return d;
}

function driftColor(d: number): string {
  return d <= -8 ? "var(--bad)" : d < -2 ? "var(--warn)" : d > 2 ? "var(--good)" : "var(--ink-2)";
}

export function DeriveAutoritariaView({ onOpen }: { onOpen: (iso: string) => void }) {
  const t = useT();
  const { lang } = useLang();
  const d = useDrift();
  const [sort, setSort] = useState<"drift" | "freedom" | "risk">("drift");
  const rows = useMemo(() => {
    if (!d) return [];
    const r = [...d.rows];
    if (sort === "drift") r.sort((a, b) => a.composite_drift - b.composite_drift);
    else if (sort === "freedom") r.sort((a, b) => a.composite_now - b.composite_now);
    else r.sort((a, b) => b.tyranny_risk - a.tyranny_risk);
    return r;
  }, [d, sort]);
  if (!d) return <div className="text-[var(--ink-3)] text-sm animate-pulse">{t("components-democracy-AutoritariaDrift.loading")}</div>;
  const pickPillar = (p: { id: string; label_es: string; label_en?: string }) =>
    lang === "en" ? (p.label_en ?? p.label_es) : lang === "pt" ? (PILLAR_PT[p.id] ?? p.label_es) : p.label_es;
  const pillarLabel = (id: string) => { const p = d.pillars.find((x) => x.id === id); return p ? pickPillar(p) : id; };

  const th = (k: typeof sort, label: string) => (
    <button onClick={() => setSort(k)} className={`font-mono text-[10px] uppercase tracking-[0.14em] transition-colors ${sort === k ? "text-[var(--accent)]" : "text-[var(--ink-3)] hover:text-[var(--ink)]"}`}>
      {label}{sort === k ? " ↓" : ""}
    </button>
  );

  return (
    <div>
      <p className="text-[13px] text-[var(--ink-2)] max-w-3xl mb-5 leading-relaxed">
        {t("components-democracy-AutoritariaDrift.intro_lead")}
        <strong className="text-[var(--ink)]"> {t("components-democracy-AutoritariaDrift.intro_emphasis", { years: d.drift_window_years })}</strong>
        {t("components-democracy-AutoritariaDrift.intro_tail")}
      </p>
      <div className="overflow-x-auto -mx-6 px-6">
        <table className="w-full min-w-[860px] border-collapse">
          <thead>
            <tr className="border-b border-[var(--hairline)]">
              <th className="text-left py-2 pr-3 w-8 font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)]">#</th>
              <th className="text-left py-2 pr-3 font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)]">{t("components-democracy-AutoritariaDrift.col_country")}</th>
              <th className="text-left py-2 px-3">{th("freedom", t("components-democracy-AutoritariaDrift.col_freedom_today"))}</th>
              <th className="text-right py-2 px-3">{th("drift", t("components-democracy-AutoritariaDrift.col_drift", { years: d.drift_window_years }))}</th>
              {d.pillars.map((p) => (
                <th key={p.id} className="text-right py-2 px-3 hidden lg:table-cell font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)]" title={pickPillar(p)}>
                  {pickPillar(p).split(" ")[0]}
                </th>
              ))}
              <th className="text-left py-2 pl-3 font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)]">{t("components-democracy-AutoritariaDrift.col_worst_pillar")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.iso} onClick={() => onOpen(r.iso)} className="border-b border-[var(--hairline-2)] cursor-pointer hover:bg-[var(--bg-soft)] transition-colors">
                <td className="py-2.5 pr-3 font-mono text-[11px] text-[var(--ink-3)] tabular-nums">{i + 1}</td>
                <td className="py-2.5 pr-3 text-[var(--ink)] text-sm">{r.name_es}</td>
                <td className="py-2.5 px-3 tabular-nums text-sm" style={{ color: scoreTone(r.composite_now) }}>
                  <Traced value={r.composite_now} geography={r.iso} year={r.year_now} cite={`vdem-drift-${r.iso.toLowerCase()}`} label={t("components-democracy-AutoritariaDrift.traced_freedom_label")} />
                </td>
                <td className="py-2.5 px-3 text-right tabular-nums text-sm" style={{ color: driftColor(r.composite_drift) }}>
                  {r.composite_drift > 0 ? "+" : ""}{r.composite_drift}
                </td>
                {d.pillars.map((p) => {
                  const pl = r.pillars.find((x) => x.id === p.id);
                  return (
                    <td key={p.id} className="py-2.5 px-3 text-right tabular-nums text-[13px] hidden lg:table-cell" style={{ color: driftColor(pl?.drift ?? 0) }}>
                      {pl ? `${pl.drift > 0 ? "+" : ""}${pl.drift}` : "—"}
                    </td>
                  );
                })}
                <td className="py-2.5 pl-3">
                  <span className="font-mono text-[10px] px-2 py-0.5 rounded-full" style={{ backgroundColor: "var(--bad-soft)", color: "var(--bad)" }}>
                    {pillarLabel(r.worst_pillar)}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-4 font-mono text-[10px] text-[var(--ink-3)] max-w-3xl leading-relaxed">
        {d.method}
      </p>
    </div>
  );
}
