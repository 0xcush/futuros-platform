// Canonical nouns for the two taxonomies that must not collapse (HQ T-unify).
//
// The ten sectoral measures are ejes / axes / eixos. On-disk slugs stay
// ParameterSlug (`trabajo-economia`, …) — this file does not rename cache
// files. The four strategic measures are pilares estratégicos, a different type.
//
// Pilot progress has one public list. On-disk FieldStatus still carries
// designed / scaling / failed; normalizePilotStage maps those at the boundary.

import { PARAMETER_SLUGS, type ParameterSlug } from "@/shared";

/** The ten sectoral measures. Alias of the locked ParameterSlug union. */
export type EjeId = ParameterSlug;

export const EJE_IDS: readonly EjeId[] = PARAMETER_SLUGS;

export type PilarId =
  | "fideicomiso-de-datos"
  | "modelo-soberano"
  | "gobernanza-y-democracia"
  | "inteligencia-de-frontera";

export const PILAR_IDS: readonly PilarId[] = [
  "fideicomiso-de-datos",
  "modelo-soberano",
  "gobernanza-y-democracia",
  "inteligencia-de-frontera",
] as const;

/** Single public pilot-stage list. No concept / mvp / scaling parallel enum. */
export type PilotStage = "idea" | "design" | "funded" | "piloting" | "scaled";

export const PILOT_STAGES: readonly PilotStage[] = [
  "idea",
  "design",
  "funded",
  "piloting",
  "scaled",
] as const;

const PILOT_STAGE_SET = new Set<string>(PILOT_STAGES);

const STAGE_ALIASES: Record<string, PilotStage> = {
  idea: "idea",
  concept: "idea",
  design: "design",
  designed: "design",
  mvp: "design",
  funded: "funded",
  piloting: "piloting",
  scaled: "scaled",
  scaling: "scaled",
};

export function isPilotStage(v: string | null | undefined): v is PilotStage {
  return typeof v === "string" && PILOT_STAGE_SET.has(v);
}

/** Map catalog / intake / retired tokens onto the one public list. */
export function normalizePilotStage(raw: string | null | undefined): PilotStage | null {
  if (!raw) return null;
  return STAGE_ALIASES[raw] ?? null;
}
