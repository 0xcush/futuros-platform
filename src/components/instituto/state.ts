// Pure state for the /investigacion landing: the gate + ceremony reducer and
// the research-intake helpers around the shared FormState (draft sanitizer,
// section III toggles feeding the ranking). The intake rules themselves live in
// server/research-intake/ia-research-intake.ts. No React, no fetch, no DOM:
// everything here is tested in state.test.ts.

import { THEME_IDS } from "@/lib/instituto-content";
import {
  AVAILABILITY,
  PUBLICATION_FORMAT,
  RATE_BASIS,
  RESTRICTIONS,
  emptyFormState,
  type FormState,
  type Option,
  type RestrictionValue,
} from "@server/research-intake/ia-research-intake";

// ── gate + ceremony ─────────────────────────────────────────────────────────

/** The ring's visual phase. closed → accepted → open → welcome, and whole after a join. */
export type RingPhase = "closed" | "accepted" | "open" | "welcome" | "whole";
export type View = "checking" | "gate" | "ceremony" | "page";
export type GateMessage = "wrong" | "rate" | "unavailable" | "expired" | "network";
export type ContentStatus = "idle" | "loading" | "ready" | "late" | "error";
/** full ≈ 2.4 s; short = 600 ms (return visit); reduced = jump to the end state. */
export type CeremonyMode = "full" | "short" | "reduced";

export interface Receipt {
  /** ISO day of the submission, formatted by the view. */
  date: string;
  themes: number[];
}

export interface InstState {
  view: View;
  phase: RingPhase;
  mode: CeremonyMode;
  /** False when the gate is not configured on this deployment. */
  available: boolean;
  message: GateMessage | null;
  busy: boolean;
  content: ContentStatus;
  receipt: Receipt | null;
}

export type InstAction =
  | { type: "access"; unlocked: boolean; available: boolean; seen: boolean; reduced: boolean }
  | { type: "accessFailed" }
  | { type: "submit" }
  | { type: "unlockFailed"; message: GateMessage }
  | { type: "unlocked"; reduced: boolean }
  | { type: "advance"; phase: "open" | "welcome" }
  | { type: "end" }
  | { type: "skip" }
  | { type: "contentLoading" }
  | { type: "contentReady" }
  | { type: "contentLocked" }
  | { type: "contentFailed" }
  | { type: "contentLate" }
  | { type: "joined"; receipt: Receipt }
  | { type: "locked" };

export const initialInstState: InstState = {
  view: "checking",
  phase: "closed",
  mode: "full",
  available: true,
  message: null,
  busy: false,
  content: "idle",
  receipt: null,
};

/** Ceremony beats in ms from the moment the unlock is granted. */
export const CEREMONY_TIMING: Record<"full" | "short", { open: number; welcome: number; end: number }> = {
  full: { open: 700, welcome: 1600, end: 2400 },
  short: { open: 0, welcome: 300, end: 600 },
};
/** Reduced motion: one 240 ms fade into the end state. */
export const REDUCED_FADE_MS = 240;
/** How long the skeleton holds for late content before offering a retry. */
export const CONTENT_GRACE_MS = 3000;
/** The closing beat after a stored intake (200 persisted:true). */
export const CLOSING_MS = 1200;

function startCeremony(state: InstState, mode: CeremonyMode): InstState {
  if (mode === "reduced") {
    return { ...state, view: "page", phase: "welcome", mode, busy: false, message: null };
  }
  return { ...state, view: "ceremony", phase: mode === "short" ? "open" : "accepted", mode, busy: false, message: null };
}

export function instReducer(state: InstState, action: InstAction): InstState {
  switch (action.type) {
    case "access":
      if (!action.unlocked) return { ...state, view: "gate", phase: "closed", available: action.available };
      return startCeremony(
        { ...state, available: action.available },
        action.reduced ? "reduced" : action.seen ? "short" : "full",
      );
    case "accessFailed":
      return { ...state, view: "gate", phase: "closed" };
    case "submit":
      return { ...state, busy: true, message: null };
    case "unlockFailed":
      return { ...state, busy: false, message: action.message, view: "gate", phase: "closed" };
    case "unlocked":
      return startCeremony(state, action.reduced ? "reduced" : "full");
    case "advance":
      if (state.view !== "ceremony") return state;
      if (action.phase === "open" && state.phase !== "accepted") return state;
      if (action.phase === "welcome" && state.phase !== "accepted" && state.phase !== "open") return state;
      return { ...state, phase: action.phase };
    case "end":
      if (state.view !== "ceremony") return state;
      return { ...state, view: "page", phase: "welcome" };
    case "skip":
      // A ceremony action: from any ring phase it lands on the end state.
      if (state.view !== "ceremony") return state;
      return { ...state, view: "page", phase: "welcome" };
    case "contentLoading":
      return { ...state, content: state.content === "ready" ? "ready" : "loading" };
    case "contentReady":
      return { ...state, content: "ready" };
    case "contentLocked":
      return { ...state, view: "gate", phase: "closed", message: "expired", busy: false, content: "idle", receipt: null };
    case "contentFailed":
      return { ...state, content: state.content === "ready" ? "ready" : "error" };
    case "contentLate":
      return state.content === "loading" ? { ...state, content: "late" } : state;
    case "joined":
      return { ...state, phase: "whole", receipt: action.receipt };
    case "locked":
      return { ...initialInstState, view: "gate", available: state.available };
    default:
      return state;
  }
}

export function gateMessageFor(status: number): GateMessage {
  if (status === 401) return "wrong";
  if (status === 429) return "rate";
  if (status === 503) return "unavailable";
  return "network";
}

// ── research intake (section VII) ──────────────────────────────────────────
//
// The form state is the intake module's FormState. Section III's "Me interesa"
// toggles write into it directly: a theme marked there goes to the first free
// ranking slot (1ª, 2ª, 3ª in the order marked) and, once the three are taken,
// to other_verticals. Everything stays editable in the form itself.

const RANK_KEYS = ["vertical_choice_1", "vertical_choice_2", "vertical_choice_3"] as const;

/** Themes the form currently holds: the ranking in slot order, then other_verticals. */
export function markedThemes(f: FormState): number[] {
  const out: number[] = [];
  for (const k of RANK_KEYS) {
    const v = f[k];
    if (v !== null && !out.includes(v)) out.push(v);
  }
  for (const v of f.other_verticals) if (!out.includes(v)) out.push(v);
  return out;
}

/**
 * Section III toggle. Marking a theme puts it in the first empty ranking slot,
 * or appends it to other_verticals when the ranking is full. Unmarking removes
 * it wherever it is; the ranking then closes the gap and the earliest other
 * theme moves up into the freed third slot.
 */
export function toggleInterest(f: FormState, n: number): FormState {
  if (!(THEME_IDS as readonly number[]).includes(n)) return f;
  const ranked = RANK_KEYS.map((k) => f[k]);
  const inRank = ranked.includes(n);
  const inOthers = f.other_verticals.includes(n);
  if (!inRank && !inOthers) {
    const free = ranked.indexOf(null);
    if (free >= 0) return { ...f, [RANK_KEYS[free]!]: n };
    return { ...f, other_verticals: [...f.other_verticals, n] };
  }
  if (inOthers && !inRank) return { ...f, other_verticals: f.other_verticals.filter((v) => v !== n) };
  const rest = ranked.filter((v): v is number => v !== null && v !== n);
  const others = f.other_verticals.filter((v) => v !== n);
  while (rest.length < 3 && others.length > 0) rest.push(others.shift()!);
  return {
    ...f,
    vertical_choice_1: rest[0] ?? null,
    vertical_choice_2: rest[1] ?? null,
    vertical_choice_3: rest[2] ?? null,
    other_verticals: others,
  };
}

const str = (v: unknown, max: number): string => (typeof v === "string" ? v.slice(0, max) : "");
const themeOrNull = (v: unknown): number | null =>
  typeof v === "number" && (THEME_IDS as readonly number[]).includes(v) ? v : null;
function oneOf<V extends string>(v: unknown, opts: readonly Option<V>[]): V | "" {
  return typeof v === "string" && opts.some((o) => o.value === v) ? (v as V) : "";
}

/**
 * The form's starting state from a stored sessionStorage draft. The draft is
 * untrusted: only known keys of the right type survive, text is capped a little
 * above the field limits (validation then reports the overflow, nothing is
 * silently cut at the limit).
 */
export function intakeFromStored(stored: unknown): FormState {
  const s = stored && typeof stored === "object" && !Array.isArray(stored) ? (stored as Record<string, unknown>) : {};
  const base = emptyFormState();
  const others = Array.isArray(s.other_verticals) ? s.other_verticals.map(themeOrNull).filter((v): v is number => v !== null) : [];
  const restrictions = Array.isArray(s.institutional_restrictions)
    ? s.institutional_restrictions.filter(
        (v): v is RestrictionValue => typeof v === "string" && RESTRICTIONS.some((o) => o.value === v),
      )
    : [];
  return {
    ...base,
    email: str(s.email, 300),
    whatsapp: str(s.whatsapp, 40),
    country: str(s.country, 8),
    country_other: str(s.country_other, 120),
    institution: str(s.institution, 240),
    role: str(s.role, 200),
    full_name: str(s.full_name, 200),
    vertical_choice_1: themeOrNull(s.vertical_choice_1),
    vertical_choice_2: themeOrNull(s.vertical_choice_2),
    vertical_choice_3: themeOrNull(s.vertical_choice_3),
    other_verticals: [...new Set(others)],
    availability: oneOf(s.availability, AVAILABILITY),
    availability_other: str(s.availability_other, 400),
    unavailable_dates: str(s.unavailable_dates, 2200),
    rate_basis: oneOf(s.rate_basis, RATE_BASIS),
    rate_other: str(s.rate_other, 400),
    rate_amount: str(s.rate_amount, 40),
    rate_currency: str(s.rate_currency, 12),
    publication_format: oneOf(s.publication_format, PUBLICATION_FORMAT),
    invitees: str(s.invitees, 3200),
    networks: str(s.networks, 2200),
    data_sources: str(s.data_sources, 2200),
    institutional_restrictions: [...new Set(restrictions)],
    restriction_details: str(s.restriction_details, 2200),
  };
}
