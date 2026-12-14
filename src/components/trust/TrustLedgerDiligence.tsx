import { useT } from "@/i18n/I18nProvider";
import {
  artifactDisclosure,
  TRUST_DILIGENCE_KEYS as K,
  type ContributionsSummary,
  type TrustLedgerView,
} from "@/lib/trust-ledger-state";

/**
 * The trust ledger's diligence disclosure — the honesty pattern the empty
 * falsifications ledger set, applied to the Data Trust registry (Pillar 1).
 *
 * When the public ledger holds zero contributions, a diligence reviewer (a
 * ministry screen-share) must see the real state in one screenshot: an explicit
 * `count: 0`, the license gate that governs what each pledge may become, the
 * statement that no demo/seed rows exist, and a live link to the artifact that
 * proves it (/api/v1/contributions.json). Never a blank table, never invented
 * rows. `ledger_off` (shared ledger unconfigured on this deployment) is
 * disclosed as its own state — distinct from "configured and honestly empty".
 *
 * Every number and date on screen comes from `summary` (the artifact a reviewer
 * would curl), never a literal: the count, the generated date, and the gate
 * sentence the artifact itself publishes. When the artifact omits a field the
 * panel drops it rather than inventing one — an absent `license_gate` shows no
 * note at all instead of a plausible-sounding gate we made up.
 *
 * License-posture bullets mirror `corpusPosture` in src/lib/trust-receipt-web.ts
 * (server twin: server/trust/license-gate.ts) — cite-only → citation reference
 * only; non-commercial → aggregates only; open/cc-by/share-alike → bakeable.
 *
 * For `populated` it collapses to a one-line license-gated summary (used on
 * /confianza; /contribuir renders its own recent-rows list instead).
 */
export function TrustLedgerDiligence({
  view,
  summary,
  className = "",
}: {
  view: TrustLedgerView;
  /** Artifact numbers when the caller fetched /api/v1/contributions.json. */
  summary?: ContributionsSummary | null;
  className?: string;
}) {
  const t = useT();
  const { count, licenseGate, generatedOn } = artifactDisclosure(summary);

  if (view === "populated") {
    return (
      <p className={`text-sm opacity-75 max-w-[640px] ${className}`}>
        {t(K.populatedLine, {
          count,
          redistributable: summary?.redistributable ?? 0,
          citation_only: summary?.citation_only ?? 0,
        })}{" "}
        <a href="/api/v1/contributions.json" className="text-[var(--color-accent)] hover:underline font-mono text-xs">
          /api/v1/contributions.json ↗
        </a>
      </p>
    );
  }

  return (
    <section
      role="status"
      data-testid="trust-ledger-diligence"
      className={`border border-[var(--hairline)] bg-[var(--paper-2)] rounded-lg p-4 max-w-[640px] ${className}`}
    >
      <div className="flex items-baseline justify-between gap-3 flex-wrap">
        <span className="kicker text-[11px] uppercase tracking-wider opacity-60">{t(K.kicker)}</span>
        {generatedOn && (
          <span className="font-mono text-[10px] opacity-45">
            {t(K.generatedLabel)} {generatedOn}
          </span>
        )}
      </div>

      <div className="mt-2 flex items-baseline gap-2.5">
        <span className="text-3xl font-mono font-semibold tabular-nums leading-none">{count}</span>
        <span className="kicker text-[10px] uppercase tracking-wider opacity-55">{t(K.countLabel)}</span>
      </div>

      <p className="text-sm opacity-80 mt-2.5 max-w-[62ch]">
        {t(view === "ledger_off" ? K.stateLedgerOff : K.stateEmpty)}
      </p>
      <p className="text-[13px] opacity-70 mt-1.5 max-w-[62ch]">{t(K.noDemo)}</p>

      <div className="mt-3.5">
        <div className="kicker text-[10px] uppercase tracking-wider opacity-55 mb-1.5">{t(K.gateTitle)}</div>
        <ul className="text-[12px] leading-5 opacity-75 space-y-1">
          <li className="pl-3 border-l-2 border-[var(--hairline)]">{t(K.gateCiteOnly)}</li>
          <li className="pl-3 border-l-2 border-[var(--hairline)]">{t(K.gateNonCommercial)}</li>
          <li className="pl-3 border-l-2 border-[var(--hairline)]">{t(K.gateOpen)}</li>
        </ul>
        {/* The gate sentence the artifact itself publishes, verbatim — the three
            bullets above are our reading of it, this is the machine-readable
            original a reviewer can diff against the JSON. Absent when the
            artifact carries no license_gate; we never substitute a plausible one. */}
        {licenseGate && (
          <p className="font-mono text-[10px] leading-4 opacity-55 mt-2 max-w-[62ch] break-words">
            <span className="opacity-75">{t(K.gateArtifactLabel)}</span> {licenseGate}
          </p>
        )}
      </div>

      <p className="font-mono text-[11px] opacity-65 mt-3.5 break-all">
        {t(K.verifyLabel)}{" "}
        <a href="/api/v1/contributions.json" className="text-[var(--color-accent)] hover:underline">
          GET /api/v1/contributions.json
        </a>{" "}
        <span className="opacity-70">{`→ { "count": ${count}, "contributions": [] }`}</span>
      </p>
    </section>
  );
}

export default TrustLedgerDiligence;
