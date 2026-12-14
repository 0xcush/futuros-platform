// Investment-readiness staging — the investor-facing credibility lens.
//
// The library carries a few hundred pilots whose raw `field_status` runs from
// "idea" to "scaled". Presenting that flat catalog to a professional investor
// reads as undifferentiated volume; collapsing it into three honest tiers turns
// it into a funnel an investment committee can actually screen (31 · 216 · 90
// over the 337-record index of 2026-08-13 — the UI counts it live, never here).
//
// The mapping is deliberately conservative: a pilot only earns the top tier
// when it is flagged `real`, has real-world traction (piloting/scaled) AND
// carries ≥3 primary sources — the exact rule the UI tooltip documents, now
// enforced in code so the tier can never drift from its own claim. Designs —
// however well-modeled — sit in "in development" until a sponsor or capital
// commitment moves them. This is the rule the UI documents so the tier is
// never a black box.

export type InvestmentTier = "investment-ready" | "in-development" | "concept";

/** Number of primary sources the top tier requires. */
export const READY_MIN_SOURCES = 3;

/** Minimal shape both PilotIndexEntry and PilotTemplate satisfy. */
export interface StageLike {
  field_status?: string;
  real_or_designed?: string;
  /** Index entries carry the pre-counted total… */
  source_url_count?: number;
  /** …full templates carry the array itself. */
  source_urls?: unknown[];
}

/** Primary-source count from either shape (index count or template array). */
export function sourceCount(p: StageLike): number {
  return p.source_url_count ?? p.source_urls?.length ?? 0;
}

/**
 * Collapse raw field_status × real_or_designed into the three investor tiers.
 *
 *  investment-ready — operating in the real world: real + (piloting|scaling|scaled)
 *  in-development   — a bankable design or a funded/real-but-early proposal
 *  concept          — earliest stage (designed-only idea, or unknown)
 *
 * This is a ROLLUP of `field_status` (src/lib/pilot-stage.ts), not a fourth
 * vocabulary: it is the catalog-wide filter, while the per-pilot chip keeps
 * showing the canonical status. The UI labels it as such (`pilots.tier.note`).
 */
export function investmentTier(p: StageLike): InvestmentTier {
  const fs = p.field_status;
  const real = p.real_or_designed === "real";

  if (
    real &&
    (fs === "piloting" || fs === "scaled" || fs === "scaling") &&
    sourceCount(p) >= READY_MIN_SOURCES
  ) {
    return "investment-ready";
  }
  if (fs === "funded" || fs === "designed") return "in-development";
  if (real && fs === "idea") return "in-development";
  return "concept";
}

/** Sort weight — investment-ready leads the catalog. */
export const TIER_RANK: Record<InvestmentTier, number> = {
  "investment-ready": 0,
  "in-development": 1,
  concept: 2,
};

/** Stable display order for chips/summaries. */
export const TIER_ORDER: InvestmentTier[] = [
  "investment-ready",
  "in-development",
  "concept",
];

export interface TierMeta {
  tier: InvestmentTier;
  /** i18n key for the full label. */
  labelKey: string;
  /** i18n key for the compact summary-chip label. */
  shortKey: string;
  /** Filled glyph implying maturity (● ready, ◐ developing, ○ concept). */
  glyph: string;
  /** Tailwind classes for text + border, matched to the design tokens. */
  tone: string;
  /** Subtle left-accent border colour for cards. */
  accentVar: string;
}

const META: Record<InvestmentTier, TierMeta> = {
  "investment-ready": {
    tier: "investment-ready",
    labelKey: "pilots.tier.ready",
    shortKey: "pilots.tier.ready.short",
    glyph: "●",
    tone: "text-[var(--accent)] border-[var(--accent)] bg-[var(--accent-soft)]",
    accentVar: "var(--accent)",
  },
  "in-development": {
    tier: "in-development",
    labelKey: "pilots.tier.dev",
    shortKey: "pilots.tier.dev.short",
    glyph: "◐",
    tone: "text-[var(--warn)] border-[var(--warn)]",
    accentVar: "var(--warn)",
  },
  concept: {
    tier: "concept",
    labelKey: "pilots.tier.concept",
    shortKey: "pilots.tier.concept.short",
    glyph: "○",
    tone: "text-[var(--ink-3)] border-[var(--hairline)]",
    accentVar: "var(--hairline)",
  },
};

export function tierMeta(tier: InvestmentTier): TierMeta {
  return META[tier];
}

/** Count pilots per tier for the catalog summary header. */
export function tierCounts<T extends StageLike>(
  entries: T[],
): Record<InvestmentTier, number> {
  const out: Record<InvestmentTier, number> = {
    "investment-ready": 0,
    "in-development": 0,
    concept: 0,
  };
  for (const e of entries) out[investmentTier(e)]++;
  return out;
}
