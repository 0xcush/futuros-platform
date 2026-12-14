import type { RiskLine } from "@/types/pilot";
import { useT, useLang } from "@/i18n/I18nProvider";
import { pickLocalized } from "@/lib/localize-geo";
import { highlightFacts } from "./_highlight";

const TYPE_TONE: Record<RiskLine["type"], { color: string; ring: string }> = {
  exo:          { color: "var(--cite)",     ring: "rgba(26,83,147,0.20)" },
  endo:         { color: "var(--ink-2)",    ring: "rgba(77,84,94,0.20)" },
  reputational: { color: "var(--warn)",     ring: "rgba(138,90,8,0.20)"  },
  capture:      { color: "var(--bad)",      ring: "rgba(179,37,31,0.20)"  },
};

export function RiskRegister({ risks }: { risks: RiskLine[] }) {
  const t = useT();
  const { lang } = useLang();
  const TYPE_LABEL: Record<string, string> = {
    exo: t("pilots.risk.exo"),
    endo: t("pilots.risk.endo"),
    reputational: t("pilots.risk.reputational"),
    capture: t("pilots.risk.capture"),
  };
  // Sort by severity descending so the highest-risk lines lead.
  const ordered = [...risks].sort((a, b) => b.severity - a.severity);

  // An empty register must not render. calcRiskScore divides summed severity by
  // Math.max(1, risks.length), so risks:[] scores 0 on the severity component and
  // the pilot reads as LOW RISK — an unassessed record presented as a safe one.
  // Hiding the section makes "not assessed" look like what it is: absent.
  if (ordered.length === 0) return null;

  return (
    <section className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-4 md:p-5">
      <h3 className="font-mono uppercase tracking-wider text-[11px] text-[var(--ink-3)] mb-4">
        {t("pilots.section.risks")}
      </h3>
      <ul className="space-y-2.5">
        {ordered.map((r, i) => {
          const tone = TYPE_TONE[r.type];
          return (
            <li
              key={i}
              className="grid grid-cols-[1fr_auto] sm:grid-cols-[100px_minmax(0,1fr)_44px] gap-3 items-start p-3 rounded-[2px] border"
              style={{ borderColor: tone.ring, background: "var(--bg)" }}
            >
              <span
                className="font-mono uppercase text-[11px] tracking-wider mt-0.5"
                style={{ color: tone.color }}
              >
                {TYPE_LABEL[r.type]}
              </span>
              <div className="sm:order-none order-2 col-span-2 sm:col-span-1 sm:col-start-2 sm:row-start-1">
                <div className="text-[var(--ink)] leading-relaxed text-[14px]">{pickLocalized(r, "label", lang)}</div>
                <div className="text-[var(--ink-2)] text-[13px] leading-relaxed mt-1.5">
                  {highlightFacts(pickLocalized(r, "detail", lang))}
                </div>
                <div className="text-[var(--ink-2)] text-[13px] leading-relaxed mt-2 pl-3 border-l-2"
                     style={{ borderColor: "var(--accent)" }}>
                  <span className="text-[var(--accent)] font-mono text-[11px] uppercase tracking-wider mr-1.5">
                    {t("components-pilot-RiskRegister.mitigation_label")}
                  </span>
                  {highlightFacts(pickLocalized(r, "mitigation", lang))}
                </div>
              </div>
              <SeverityBars level={r.severity} />
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function SeverityBars({ level }: { level: number }) {
  const t = useT();
  const color =
    level >= 4 ? "var(--bad)" : level >= 3 ? "var(--warn)" : "var(--accent)";
  return (
    <div className="flex flex-col items-end gap-0.5" title={t("components-pilot-RiskRegister.severity_title", { level })}>
      <div className="font-mono text-[11px] tabular-nums" style={{ color }}>
        {level}/5
      </div>
      <div className="flex gap-0.5 mt-0.5">
        {Array.from({ length: 5 }).map((_, i) => (
          <span
            key={i}
            className="inline-block w-1 h-3 rounded-[1px]"
            style={{ background: i < level ? color : "var(--hairline)" }}
          />
        ))}
      </div>
    </div>
  );
}
