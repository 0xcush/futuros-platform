// Shared display maps + formatters for financing instruments. Imported by both
// the per-pilot list (components/pilot/FinancingInstruments.tsx) and the
// /instrumentos comparator (routes/instrumentos.tsx) so labels never diverge.
import type {
  FinancingInstrumentType,
  AgencyTier,
  InstrumentStatus,
} from "@/types/financing-instrument";

/**
 * A plain module cannot call useT(), so every human-readable map here holds an
 * i18n KEY and the label is resolved at the render site (same pattern as
 * components/pilot/CapitalStack.tsx). `grant` / `guarantee` reuse CapitalStack's
 * existing keys because the ES wording is identical; the rest live in the
 * instrument namespace.
 */
export type TFn = (key: string, params?: Record<string, string | number>) => string;

export const TYPE_LABEL_KEY: Record<string, string> = {
  "grant": "components-pilot-CapitalStack.type_grant",
  "concessional-loan": "routes-instrumentos.type_concessional_loan",
  "blended": "routes-instrumentos.type_blended",
  "guarantee": "components-pilot-CapitalStack.type_guarantee",
  "equity": "routes-instrumentos.type_equity",
  "commercial-loan": "routes-instrumentos.type_commercial_loan",
};

export const TYPE_TONE: Record<string, string> = {
  "grant": "text-[var(--accent)] border-[var(--accent)]",
  "concessional-loan": "text-[var(--accent-2)] border-[var(--accent-2)]",
  "blended": "text-[var(--series-6)] border-[var(--series-6)]",
  "guarantee": "text-[var(--series-4)] border-[var(--series-4)]",
  "equity": "text-[var(--ink-2)] border-[var(--ink-2)]",
  "commercial-loan": "text-[var(--ink-2)] border-[var(--ink-2)]",
};

export const TIER_LABEL_KEY: Record<string, string> = {
  "national-agency": "routes-instrumentos.tier_national_agency",
  "multilateral-bank": "routes-instrumentos.tier_multilateral_bank",
  "dfi": "routes-instrumentos.tier_dfi",
  "philanthropy": "routes-instrumentos.tier_philanthropy",
  "private": "routes-instrumentos.tier_private",
};

/** Tier sort weight — national-agency first (the comparator's reason to exist). */
export const TIER_ORDER: Record<string, number> = {
  "national-agency": 0,
  "multilateral-bank": 1,
  "dfi": 2,
  "philanthropy": 3,
  "private": 4,
};

export const STATUS_LABEL_KEY: Record<string, string> = {
  open: "routes-instrumentos.status_open",
  rolling: "routes-instrumentos.status_rolling",
  closed: "routes-instrumentos.status_closed",
  suspended: "routes-instrumentos.status_suspended",
};

export const STATUS_TONE: Record<string, string> = {
  open: "text-[var(--accent)] border-[var(--accent)]",
  rolling: "text-[var(--accent-2)] border-[var(--accent-2)]",
  closed: "text-[var(--ink-3)] border-[var(--hairline-2)]",
  suspended: "text-[var(--bad)] border-[var(--bad)]",
};

export function typeLabel(t: TFn, type: FinancingInstrumentType | string): string {
  const k = TYPE_LABEL_KEY[type];
  return k ? t(k) : type;
}
export function typeTone(t: FinancingInstrumentType | string): string {
  return TYPE_TONE[t] ?? TYPE_TONE["concessional-loan"];
}
export function tierLabel(t: TFn, tier?: AgencyTier | string): string {
  if (!tier) return "—";
  const k = TIER_LABEL_KEY[tier];
  return k ? t(k) : tier;
}
export function statusLabel(t: TFn, s?: InstrumentStatus | string): string {
  if (!s) return "—";
  const k = STATUS_LABEL_KEY[s];
  return k ? t(k) : s;
}

export function reimbursableLabel(t: TFn, r?: boolean | "mixed"): string {
  if (r === true) return t("routes-instrumentos.reimbursable_yes");
  if (r === false) return t("routes-instrumentos.reimbursable_no");
  if (r === "mixed") return t("routes-instrumentos.reimbursable_mixed");
  return "—";
}

export function trlLabel(min?: number, max?: number): string {
  if (min == null && max == null) return "—";
  if (min != null && max != null) return `TRL ${min}–${max}`;
  return `TRL ${min ?? max}`;
}

export function pctLabel(n?: number): string {
  return n == null ? "—" : `${n}%`;
}

export function monthsLabel(n?: number): string {
  return n == null ? "—" : `~${n} m`;
}
