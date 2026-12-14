import type { PilotKpis } from "@/types/pilot";
import { fmtUsd } from "@/lib/pilot-engine";
import { useT, useLang } from "@/i18n/I18nProvider";

type Tone = "good" | "warn" | "bad" | "neutral";

/**
 * Live KPI sidebar. Two visual tiers:
 *   - "headline" — the two numbers an investor checks first (IRR, payback)
 *   - "grid"     — the rest, two-up, each tone-coded by direction
 * Tones are computed inline from the kpi values themselves so the panel
 * adapts as sliders move.
 */
export function KpiPanel({ kpis }: { kpis: PilotKpis }) {
  const t = useT();
  const { lang } = useLang();

  const paybackTxt =
    kpis.payback_years == null
      ? t("pilots.kpi.payback_na")
      : t("pilots.kpi.payback_years", { y: kpis.payback_years.toFixed(1) });

  // Tone heuristics — kept conservative so the colors mean something.
  const irrTone: Tone =
    kpis.irr_pct == null ? "neutral" : kpis.irr_pct >= 15 ? "good" : kpis.irr_pct >= 8 ? "warn" : "bad";
  const paybackTone: Tone =
    kpis.payback_years == null
      ? "bad"
      : kpis.payback_years <= 3
        ? "good"
        : kpis.payback_years <= 6
          ? "warn"
          : "bad";
  const riskTone: Tone =
    kpis.risk_score < 40 ? "good" : kpis.risk_score < 65 ? "warn" : "bad";
  const bankTone: Tone =
    kpis.bankability_score >= Math.ceil((kpis.bankability_max ?? 10) * 0.7)
      ? "good"
      : kpis.bankability_score >= Math.ceil((kpis.bankability_max ?? 10) * 0.45)
        ? "warn"
        : "bad";
  const npvTone: Tone = kpis.npv_usd > 0 ? "good" : "bad";

  return (
    <section className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-4">
      <h3 className="font-mono uppercase tracking-wider text-[11px] text-[var(--ink-3)] mb-3">
        {t("pilots.section.kpis")}
      </h3>

      {/* Headline row */}
      <div className="grid grid-cols-2 gap-2 mb-3">
        <HeadlineKpi
          label={t("pilots.kpi.irr")}
          value={kpis.irr_pct == null ? "—" : `${kpis.irr_capped ? "≥" : ""}${kpis.irr_pct}%`}
          tone={irrTone}
        />
        <HeadlineKpi label={t("pilots.kpi.payback")} value={paybackTxt} tone={paybackTone} />
      </div>

      {/* Economic grid */}
      <div className="grid grid-cols-2 gap-2">
        <Kpi label={t("pilots.kpi.capex")} value={fmtUsd(kpis.capex_usd)} tone="neutral" />
        <Kpi label={t("pilots.kpi.opex")} value={fmtUsd(kpis.opex_usd_yr)} tone="neutral" />
        <Kpi label={t("pilots.kpi.npv")} value={fmtUsd(kpis.npv_usd)} tone={npvTone} />
        <Kpi
          label={t("pilots.kpi.usd_per_impact")}
          value={fmtUsd(kpis.cost_per_impact_usd)}
          tone="neutral"
        />
        <Kpi
          label={t("pilots.kpi.impact", { unit: kpis.impact_unit })}
          value={kpis.impact_per_yr.toLocaleString(lang)}
          tone="good"
          full
        />
        <Kpi label={t("pilots.kpi.risk")} value={`${kpis.risk_score}`} tone={riskTone} />
        <Kpi
          label={t("pilots.kpi.bankability")}
          value={`${kpis.bankability_score}/${kpis.bankability_max ?? 10}`}
          tone={bankTone}
        />
        <Kpi
          label={t("pilots.kpi.ttfi")}
          value={t("pilots.kpi.months", { m: kpis.time_to_first_impact_months })}
          tone="neutral"
          full
        />
      </div>
    </section>
  );
}

function HeadlineKpi({ label, value, tone }: { label: string; value: string; tone: Tone }) {
  const { color, ring } = toneSwatch(tone);
  return (
    <div
      className="border bg-[var(--paper-2)] rounded-[2px] p-2.5"
      style={{ borderColor: ring }}
    >
      <div className="text-[10px] font-mono uppercase tracking-wider text-[var(--ink-3)] line-clamp-1">
        {label}
      </div>
      <div className="font-mono text-lg mt-0.5 tabular-nums" style={{ color }}>
        {value}
      </div>
    </div>
  );
}

function Kpi({ label, value, tone, full }: { label: string; value: string; tone: Tone; full?: boolean }) {
  const { color } = toneSwatch(tone);
  return (
    <div
      className={`bg-[var(--paper-2)] border border-[var(--hairline-2)] rounded-[2px] p-2 ${full ? "col-span-2" : ""}`}
    >
      <div className="text-[10px] font-mono uppercase tracking-wider text-[var(--ink-3)] line-clamp-1">
        {label}
      </div>
      <div className="font-mono text-sm mt-0.5 tabular-nums" style={{ color }}>
        {value}
      </div>
    </div>
  );
}

function toneSwatch(tone: Tone): { color: string; ring: string } {
  switch (tone) {
    case "good":
      return { color: "var(--accent-2)", ring: "var(--accent-soft)" };
    case "warn":
      return { color: "var(--warn)", ring: "var(--warn-soft)" };
    case "bad":
      return { color: "var(--bad)", ring: "var(--bad-soft)" };
    default:
      return { color: "var(--ink)", ring: "var(--hairline)" };
  }
}
