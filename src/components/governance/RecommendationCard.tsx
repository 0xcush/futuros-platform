/**
 * Recomendación canónica del estatuto institucional.
 * Renderiza el lead del spine /governance: Alianza Futuros independiente,
 * con BID/CAF como brazos financieros y CEPAL como brazo analítico.
 *
 * Las siglas institucionales NO se escriben aquí ni en los diccionarios: el
 * lector inglés lee IDB/ECLAC y el hispano BID/CEPAL, así que salen siempre de
 * `orgAcronym()`. El diccionario aporta la frase con los
 * marcadores {idb} / {caf} / {eclac} / {oecd}.
 */
import { Fragment } from "react";
import { useLang, useT } from "@/i18n/I18nProvider";
import { orgAcronym, orgName, type OrgKey } from "@/lib/org-acronym";

interface RecommendationCardProps {
  className?: string;
}

/** Instituciones nombradas en `lead_body`, en el orden en que aparecen. */
const LEAD_ORGS: readonly OrgKey[] = ["idb", "caf", "eclac"];
const LEAD_TOKEN_RE = new RegExp(`\\{(${LEAD_ORGS.join("|")})\\}`);

export function RecommendationCard({ className = "" }: RecommendationCardProps) {
  const t = useT();
  const { lang } = useLang();

  const PHASE_A_GATES = [
    t("components-governance-RecommendationCard.phase_a_gate_1"),
    t("components-governance-RecommendationCard.phase_a_gate_2", {
      idb: orgAcronym("idb", lang),
      caf: orgAcronym("caf", lang),
    }),
    t("components-governance-RecommendationCard.phase_a_gate_3"),
    t("components-governance-RecommendationCard.phase_a_gate_4"),
  ];

  const PHASE_B_TRIGGERS = [
    t("components-governance-RecommendationCard.phase_b_trigger_1"),
    t("components-governance-RecommendationCard.phase_b_trigger_2"),
    t("components-governance-RecommendationCard.phase_b_trigger_3"),
    t("components-governance-RecommendationCard.phase_b_trigger_4"),
  ];

  // El split conserva los marcadores capturados, así que los índices impares
  // son siempre una clave de LEAD_ORGS y los pares, texto literal.
  const leadParts = t("components-governance-RecommendationCard.lead_body").split(LEAD_TOKEN_RE);

  return (
    <section
      className={`bg-[var(--paper)] border border-[var(--accent)]/40 rounded-[2px] p-6 ${className}`}
    >
      <header className="flex items-baseline justify-between mb-4 flex-wrap gap-2">
        <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-[var(--accent)]">
          {t("components-governance-RecommendationCard.header_version")}
        </span>
        <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--ink-3)]">
          {t("components-governance-RecommendationCard.header_supersedes")}
        </span>
      </header>

      <h2 className="text-[26px] leading-tight text-[var(--ink)] mb-3">
        {t("components-governance-RecommendationCard.heading")}
      </h2>

      <p className="text-[15px] leading-7 text-[var(--ink-2)] mb-5">
        {leadParts.map((part, i) =>
          i % 2 === 0 ? (
            <Fragment key={i}>{part}</Fragment>
          ) : (
            <strong key={i} className="text-[var(--ink)]" title={orgName(part as OrgKey, lang)}>
              {orgAcronym(part as OrgKey, lang)}
            </strong>
          ),
        )}{" "}
        <em>
          {t("components-governance-RecommendationCard.lead_emphasis")}
        </em>
        {t("components-governance-RecommendationCard.lead_period")}
      </p>

      <div className="grid md:grid-cols-2 gap-4">
        <div className="border border-[var(--hairline)] rounded-[2px] p-4 bg-[var(--paper-2)]/40">
          <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--accent)] mb-2">
            {t("components-governance-RecommendationCard.phase_a_label")}
          </div>
          <ul className="space-y-1.5 text-[13px] leading-6 text-[var(--ink-2)]">
            {PHASE_A_GATES.map((g, i) => (
              <li key={i} className="flex gap-2">
                <span className="text-[var(--accent)] font-mono">{String(i + 1).padStart(2, "0")}</span>
                <span>{g}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="border border-[var(--hairline)] rounded-[2px] p-4 bg-[var(--paper-2)]/40">
          <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--accent)] mb-2">
            {t("components-governance-RecommendationCard.phase_b_label")}
          </div>
          <ul className="space-y-1.5 text-[13px] leading-6 text-[var(--ink-2)]">
            {PHASE_B_TRIGGERS.map((g, i) => (
              <li key={i} className="flex gap-2">
                <span className="text-[var(--accent)] font-mono">{String(i + 1).padStart(2, "0")}</span>
                <span>{g}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <p className="mt-5 text-[12px] leading-6 text-[var(--ink-3)]">
        {t("components-governance-RecommendationCard.spec_label")}{" "}
        <code className="font-mono text-[var(--ink-2)]">blueprint/governance/charter.md</code>{" "}
        + <code className="font-mono text-[var(--ink-2)]">voting-rules.md</code> +{" "}
        <code className="font-mono text-[var(--ink-2)]">suspension-triggers.md</code> +{" "}
        <code className="font-mono text-[var(--ink-2)]">audit-charter.md</code> +{" "}
        <code className="font-mono text-[var(--ink-2)]">migration-criteria.md</code>.
        {t("components-governance-RecommendationCard.spec_redline", {
          oecd: orgAcronym("oecd", lang),
        })}{" "}
        <code className="font-mono text-[var(--ink-2)]">research/governance-spec/peer-treaty-redlines.md</code>.
      </p>
    </section>
  );
}
