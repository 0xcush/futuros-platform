// Pilot stage — the single progress vocabulary of the pilot catalogue.
//
// Four vocabularies described the same thing:
//
//   field_status    idea · designed · funded · piloting · scaling · scaled · failed
//   maturity        concept · mvp · scaling
//   the intake form idea · designed · funded · piloting · scaled
//   investmentTier  investment-ready · in-development · concept
//
// `maturity` carries no independent information: the generator derives it from
// field_status (scaled → "scaling", piloting → "mvp", everything else →
// "concept"), which is why 281 of 337 catalog rows read "concept" no matter how
// far along they are. It is retired from the pilot UI here — `field_status` is
// canonical, and `investmentTier` (src/lib/investment-stage.ts) stays as the one
// stage FILTER, labelled as the rollup it is. `maturity` survives in the data and
// in the strategy and chat code; nothing in /pilotos reads it any more.
//
// Two gaps this closes:
//   · `scaling` had no label anywhere, so the 3 records carrying it printed the
//     raw English token to Spanish and Portuguese readers.
//   · `funded` has 0 records in the catalog today but is a real answer on the
//     intake form (financing committed, nothing built yet), so it stays in the
//     vocabulary rather than being dropped from it.

import type { FieldStatus } from "@/types/pilot";
import { normalizePilotStage, type PilotStage } from "@/lib/taxonomy";

export type { PilotStage };
export { normalizePilotStage, PILOT_STAGES, isPilotStage } from "@/lib/taxonomy";

/** Canonical order, earliest to latest. `failed` is terminal, so it sits last. */
export const FIELD_STATUS_ORDER: readonly FieldStatus[] = [
  "idea",
  "designed",
  "funded",
  "piloting",
  "scaling",
  "scaled",
  "failed",
];

/**
 * What a proposer can select on /enviar-piloto. Same vocabulary as the catalog
 * minus `failed` — nobody submits a pilot to the portfolio as already dead.
 */
export const INTAKE_STAGES: readonly FieldStatus[] = FIELD_STATUS_ORDER.filter((s) => s !== "failed");

const FIELD_STATUS_SET = new Set<string>(FIELD_STATUS_ORDER);

export function isFieldStatus(v: string | null | undefined): v is FieldStatus {
  return typeof v === "string" && FIELD_STATUS_SET.has(v);
}

/**
 * Dictionary key for the compact chip label ("diseñado" / "designed" /
 * "desenhado"). The longer explanatory form the intake form needs lives under
 * `routes-enviar-piloto.stage_<id>` — same ids, different register.
 */
export function fieldStatusLabelKey(status: FieldStatus): string {
  return `pilots.stage.${status}`;
}

/**
 * Chip tone per status, matched to the design tokens. Ordered as a progression:
 * muted while it is only on paper, accented once it exists in the world.
 */
export const FIELD_STATUS_TONE: Record<FieldStatus, string> = {
  idea: "text-[var(--ink-3)] border-[var(--hairline)]",
  designed: "text-[var(--ink-2)] border-[var(--hairline)]",
  funded: "text-[var(--warn)] border-[var(--warn)]",
  piloting: "text-[var(--accent-2)] border-[var(--accent-2)]",
  scaling: "text-[var(--accent-2)] border-[var(--accent-2)]",
  scaled: "text-[var(--accent)] border-[var(--accent)]",
  failed: "text-[var(--bad)] border-[var(--bad)]",
};
