import { useT } from "@/i18n/I18nProvider";
import type { RiskRegisterEntry } from "@/lib/strategy";
import { severityColor, Dot } from "./shared";

/**
 * RiskRegister — pilot risks aggregated + deduped by (type, label), ranked by
 * severity. Each entry shows a severity dot, the risk type kicker, its label,
 * the mitigation carried from the highest-severity occurrence, and how many
 * matched pilots surfaced it (provenance via sourcePilotSlugs).
 *
 * EVIDENCE DISCIPLINE: nothing is computed — labels, severities, mitigations
 * are quoted from the pilots' own risk lines via the synthesis lib.
 */

/** Risk type → localized label key (falls back to the raw type). */
const TYPE_KEY: Record<string, string> = {
  exo: "estrategia.risk.type.exo",
  endo: "estrategia.risk.type.endo",
  reputational: "estrategia.risk.type.reputational",
  capture: "estrategia.risk.type.capture",
};

export function RiskRegister({ risks }: { risks: RiskRegisterEntry[] }) {
  const t = useT();

  return (
    <section>
      <div className="kicker text-[var(--ink-3)] mb-2">{t("estrategia.risk.kicker")}</div>
      {risks.length === 0 ? (
        <p className="text-[12px] text-[var(--ink-3)] border border-dashed border-[var(--hairline)] rounded-[2px] px-2.5 py-2">
          {t("estrategia.risk.empty")}
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-1.5">
          {risks.map((r, i) => {
            const typeLabel = TYPE_KEY[r.type] ? t(TYPE_KEY[r.type]) : r.type;
            return (
              <div
                key={`${r.type}-${i}`}
                className="border border-[var(--hairline)] rounded-[2px] px-2.5 py-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Dot
                      color={severityColor(r.severity)}
                      title={t("estrategia.risk.severity_title", { sev: r.severity })}
                    />
                    <span className="kicker text-[var(--ink-3)] shrink-0">{typeLabel}</span>
                    <span className="text-[13px] text-[var(--ink)] truncate">{r.label}</span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0 font-mono text-[10px] text-[var(--ink-3)]">
                    <span title={t("estrategia.risk.severity_title", { sev: r.severity })}>
                      S{r.severity}
                    </span>
                    {r.occurrences > 1 && (
                      <span title={t("estrategia.risk.occurrences_title", { n: r.occurrences })}>
                        ×{r.occurrences}
                      </span>
                    )}
                  </div>
                </div>
                {r.mitigation && (
                  <p className="text-[12px] text-[var(--ink-2)] mt-1 leading-snug">
                    <span className="text-[var(--ink-3)]">↳ </span>
                    {r.mitigation}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
