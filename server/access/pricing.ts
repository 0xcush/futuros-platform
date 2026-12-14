/**
 * Paid access pricing — credit packs for programmatic Chat API + MCP.
 *
 * Static `/api/v1/**` stays free (open-data promise). On-site SPA chat stays a
 * complimentary product surface under IP rate limits. Everything an external
 * agent or script hits — `POST /api/mcp` and cross-origin `POST /api/chat` —
 * requires a Futuros API key funded with prepaid credits.
 *
 * Credits are the unit of account (not USD per request) so we can retune
 * relative costs without changing Stripe packs. Amounts are intentional and
 * public — update this file AND the docs / `/acceso` copy together.
 */

export type CreditPackId = "starter" | "builder" | "institution";

export interface CreditPack {
  id: CreditPackId;
  /** Stripe `unit_amount` in the smallest currency unit (USD cents). */
  amount_cents: number;
  currency: "usd";
  credits: number;
  /** Short label for Checkout line item + UI. */
  label_en: string;
  label_es: string;
  label_pt: string;
}

/** Prepaid packs sold via Stripe Checkout (one-shot payment, not subscription). */
export const CREDIT_PACKS: readonly CreditPack[] = [
  {
    id: "starter",
    amount_cents: 2_900,
    currency: "usd",
    credits: 300,
    label_en: "Starter — 300 credits",
    label_es: "Inicial — 300 créditos",
    label_pt: "Inicial — 300 créditos",
  },
  {
    id: "builder",
    amount_cents: 9_900,
    currency: "usd",
    credits: 1_200,
    label_en: "Builder — 1,200 credits",
    label_es: "Constructor — 1.200 créditos",
    label_pt: "Construtor — 1.200 créditos",
  },
  {
    id: "institution",
    amount_cents: 29_900,
    currency: "usd",
    credits: 4_500,
    label_en: "Institution — 4,500 credits",
    label_es: "Institución — 4.500 créditos",
    label_pt: "Instituição — 4.500 créditos",
  },
] as const;

export function packById(id: string): CreditPack | null {
  return CREDIT_PACKS.find((p) => p.id === id) ?? null;
}

/** Credit cost schedule for metered surfaces. */
export const CREDIT_COSTS = {
  /** MCP initialize / ping / tools/list — free protocol chatter. */
  mcp_protocol: 0,
  /** One MCP `tools/call` (a batch of N charges N). */
  mcp_tool_call: 1,
  /** One programmatic chat turn (`mode: full` or default). */
  chat_turn: 5,
  /** One Deep Briefing turn — heavier tool + token budget. */
  chat_briefing: 15,
} as const;

export type CreditCostKind = keyof typeof CREDIT_COSTS;
