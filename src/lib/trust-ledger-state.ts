// Data Trust — pure view-state for the public ledger's diligence disclosure.
//
// The trust registry has three honest states, not two: the shared ledger may be
// unconfigured on a deployment (`ledger_off`), configured but genuinely empty
// (`empty`), or populated. Empty is a product guarantee, not a gap — the ledger
// accrues only real, consent-gated pledges, so a diligence reviewer must see
// "count: 0" disclosed on-screen (with the license gate that governs what each
// pledge may become), never a blank table and never seeded rows. Consumed by
// src/components/trust/TrustLedgerDiligence.tsx on /contribuir and /confianza;
// kept pure so `bun test` covers the decision table without a DOM.

export type TrustLedgerView = "ledger_off" | "empty" | "populated";

/** Which diligence state to disclose. `count > 0` always wins (rows exist and
 *  must be shown regardless of how the configuration probe resolved). */
export function trustLedgerView(ledgerConfigured: boolean, count: number): TrustLedgerView {
  if (count > 0) return "populated";
  return ledgerConfigured ? "empty" : "ledger_off";
}

/** The slice of /api/v1/contributions.json the diligence panel discloses.
 *  Mirrors buildContributionsArtifact (scripts/bake-contributions.ts). */
export interface ContributionsSummary {
  count: number;
  redistributable: number;
  citation_only: number;
  license_gate: string;
  generated_at: string;
}

/** Tolerant parse of the public contributions artifact. Returns null when the
 *  shape is not recognizable — a caller must fall back to rendering nothing
 *  rather than inventing a `count: 0` it cannot back with the artifact. */
export function parseContributionsSummary(raw: unknown): ContributionsSummary | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.count !== "number" || !Number.isFinite(r.count) || r.count < 0) return null;
  return {
    count: r.count,
    redistributable: typeof r.redistributable === "number" ? r.redistributable : 0,
    citation_only: typeof r.citation_only === "number" ? r.citation_only : 0,
    license_gate: typeof r.license_gate === "string" ? r.license_gate : "",
    generated_at: typeof r.generated_at === "string" ? r.generated_at : "",
  };
}

/** The count a surface must disclose when it holds more than one view of the
 *  ledger — the live registry probe (`/api/contribute`) and the baked public
 *  artifact (`/api/v1/contributions.json`). Rows anywhere win, so a stale zero
 *  on either side can never hide real pledges; paired with trustLedgerView it
 *  also guarantees an "empty" panel can never display a non-zero numeral. */
export function disclosedCount(...counts: Array<number | null | undefined>): number {
  let max = 0;
  for (const c of counts) {
    if (typeof c === "number" && Number.isFinite(c) && c > max) max = c;
  }
  return max;
}

/** Everything the diligence panel displays out of the artifact, resolved in one
 *  pure place so the summary→screen path is testable without a DOM. Fields the
 *  artifact omitted come back null and the panel renders nothing for them — we
 *  never fabricate a generated date or a license-gate sentence the artifact
 *  didn't publish. `count` is the one field with a fallback, because the panel's
 *  non-populated branch means zero rows either way and must still disclose the
 *  zero it promises. */
export function artifactDisclosure(summary?: ContributionsSummary | null): {
  count: number;
  licenseGate: string | null;
  generatedOn: string | null;
} {
  const gate = (summary?.license_gate ?? "").trim();
  const generated = (summary?.generated_at ?? "").trim();
  return {
    count: summary?.count ?? 0,
    licenseGate: gate.length > 0 ? gate : null,
    generatedOn: generated.length > 0 ? generated.slice(0, 10) : null,
  };
}

/**
 * Whether /contribuir's empty-registry branch should render TrustLedgerDiligence,
 * and which view to pass. Returns null when neither the live probe nor the
 * public artifact backed a count — never invent a "configured and empty,
 * count: 0" disclosure with no evidence. Also returns null for `populated`:
 * /contribuir already shows live rows (or the KPI grid); the panel's populated
 * one-liner would echo the artifact count, which can disagree with the live
 * count above. /confianza keeps its own gate (render only when the artifact
 * parses).
 */
export function contribuirPanelView(input: {
  /** True when GET /api/contribute returned stats (probe answered). */
  hasProbeStats: boolean;
  /** True when GET /api/v1/contributions.json parsed. */
  hasArtifact: boolean;
  ledgerConfigured: boolean;
  probeCount?: number | null;
  artifactCount?: number | null;
}): TrustLedgerView | null {
  if (!input.hasProbeStats && !input.hasArtifact) return null;
  const view = trustLedgerView(
    input.ledgerConfigured,
    disclosedCount(input.probeCount, input.artifactCount),
  );
  if (view === "populated") return null;
  return view;
}

/** Every dictionary key the diligence panel renders, in one place so the
 *  component and the ES/EN/PT dictionaries cannot drift apart silently —
 *  TrustLedgerDiligence.test.ts asserts each key exists in all three langs. */
export const TRUST_DILIGENCE_KEYS = {
  kicker: "components-TrustLedgerDiligence.kicker",
  countLabel: "components-TrustLedgerDiligence.count_label",
  stateEmpty: "components-TrustLedgerDiligence.state_empty",
  stateLedgerOff: "components-TrustLedgerDiligence.state_ledger_off",
  noDemo: "components-TrustLedgerDiligence.no_demo",
  gateTitle: "components-TrustLedgerDiligence.gate_title",
  gateCiteOnly: "components-TrustLedgerDiligence.gate_cite_only",
  gateNonCommercial: "components-TrustLedgerDiligence.gate_non_commercial",
  gateOpen: "components-TrustLedgerDiligence.gate_open",
  gateArtifactLabel: "components-TrustLedgerDiligence.gate_artifact_label",
  verifyLabel: "components-TrustLedgerDiligence.verify_label",
  generatedLabel: "components-TrustLedgerDiligence.generated_label",
  populatedLine: "components-TrustLedgerDiligence.populated_line",
} as const;
