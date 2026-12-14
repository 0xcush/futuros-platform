/**
 * Mapeo bipartito: cada modo de falla → mecanismo del estatuto Alianza
 * que lo neutraliza. Renderiza una matriz visual con líneas de conexión SVG.
 */

import { useEffect, useState } from "react";
import { useT } from "@/i18n/I18nProvider";
import type { MechanismMapBundle, MechanismFailureMode } from "./types";

interface MechanismMapProps {
  className?: string;
}

export function MechanismMap({ className = "" }: MechanismMapProps) {
  const t = useT();
  const [bundle, setBundle] = useState<MechanismMapBundle | null>(null);
  const [activeFailure, setActiveFailure] = useState<string | null>(null);

  useEffect(() => {
    void fetch("/data/governance/mechanism-map.json")
      .then((r) => r.json())
      .then(setBundle)
      .catch(() => setBundle(null));
  }, []);

  if (!bundle) {
    return (
      <div
        className={`bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-6 ${className}`}
      >
        <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--ink-3)]">
          {t("components-governance-MechanismMap.loading")}
        </p>
      </div>
    );
  }

  const active = activeFailure
    ? bundle.failure_modes.find((f) => f.id === activeFailure)
    : null;

  return (
    <section
      className={`bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-6 ${className}`}
    >
      <header className="flex items-baseline justify-between mb-4 flex-wrap gap-2">
        <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-[var(--accent)]">
          {t("components-governance-MechanismMap.eyebrow")}
        </span>
        <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--ink-3)]">
          {t("components-governance-MechanismMap.counts", {
            modes: bundle.failure_modes.length,
            mechanisms: bundle.alianza_design_elements.length,
          })}
        </span>
      </header>

      <h3 className="text-[20px] leading-tight text-[var(--ink)] mb-2">
        {t("components-governance-MechanismMap.heading")}
      </h3>
      <p className="text-[13px] leading-6 text-[var(--ink-2)] mb-5 max-w-3xl">
        {t("components-governance-MechanismMap.intro")}
      </p>

      <div className="grid lg:grid-cols-2 gap-3">
        {bundle.failure_modes.map((fm) => (
          <FailureCard
            key={fm.id}
            failure={fm}
            active={fm.id === activeFailure}
            onClick={() =>
              setActiveFailure(fm.id === activeFailure ? null : fm.id)
            }
          />
        ))}
      </div>

      {active && (
        <div className="mt-5 border-l-2 border-[var(--accent)] pl-4 py-2 bg-[var(--paper-2)]/40">
          <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--accent)] mb-1">
            {t("components-governance-MechanismMap.neutralizing_mechanism", {
              id: active.mechanism_id,
            })}
          </div>
          <h4 className="text-[15px] text-[var(--ink)] mb-2">{active.mechanism_label}</h4>
          <dl className="grid sm:grid-cols-2 gap-x-6 gap-y-2 font-mono text-[11px]">
            <div className="flex gap-2">
              <dt className="text-[var(--ink-3)] uppercase tracking-wider">{t("components-governance-MechanismMap.label_clause")}</dt>
              <dd className="text-[var(--ink-2)]">{active.charter_clause}</dd>
            </div>
            <div className="flex gap-2">
              <dt className="text-[var(--ink-3)] uppercase tracking-wider">{t("components-governance-MechanismMap.label_precedent")}</dt>
              <dd className="text-[var(--ink-2)]">{active.evidence_type}</dd>
            </div>
            <div className="flex gap-2 sm:col-span-2">
              <dt className="text-[var(--ink-3)] uppercase tracking-wider">{t("components-governance-MechanismMap.label_change")}</dt>
              <dd className="text-[var(--ink-2)] leading-6 font-sans">{active.what_changes}</dd>
            </div>
          </dl>
        </div>
      )}
    </section>
  );
}

function FailureCard({
  failure,
  active,
  onClick,
}: {
  failure: MechanismFailureMode;
  active: boolean;
  onClick: () => void;
}) {
  const t = useT();
  return (
    <button
      type="button"
      onClick={onClick}
      className={`text-left block w-full bg-[var(--bg)] border rounded-[2px] p-4 transition-colors ${
        active
          ? "border-[var(--accent)]"
          : "border-[var(--hairline)] hover:border-[var(--accent)]/60"
      }`}
    >
      <div className="flex items-start justify-between gap-3 mb-2">
        <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--bad)]">
          {failure.id}
        </span>
        <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--accent)]">
          → {failure.mechanism_id}
        </span>
      </div>
      <h4 className="text-[14px] leading-tight text-[var(--ink)] mb-2">
        {failure.label}
      </h4>
      {failure.examples_from_graveyard.length > 0 && (
        <p className="font-mono text-[10px] tracking-wider text-[var(--ink-3)]">
          {t("components-governance-MechanismMap.examples_prefix", {
            examples: failure.examples_from_graveyard.slice(0, 2).join(" · "),
          })}
        </p>
      )}
    </button>
  );
}
