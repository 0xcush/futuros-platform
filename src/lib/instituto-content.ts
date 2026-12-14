// Types and small constants for the password-gated /investigacion landing
// (Futuros Institute). TYPES ONLY: every /assets/*.js chunk is public, so the
// program text never lives under src/ or public/. The server serves it from
// server/investigacion/content/<lang>.json behind the unlock cookie
// (GET /api/investigacion/content).

import type { Payload as IntakePayload } from "../../server/research-intake/ia-research-intake.js";

export type InstitutoLang = "es" | "en" | "pt";
export const INSTITUTO_LANGS: readonly InstitutoLang[] = ["es", "en", "pt"];

/** Countries the intake form offers, ISO 3166-1 alpha-2. "other" is the escape hatch.
 *  Mirrored as INTAKE_COUNTRIES in the import-free intake module (pinned by its test). */
export const INSTITUTO_COUNTRIES = [
  "AR", "BO", "BR", "BZ", "CL", "CO", "CR", "CU", "DO", "EC", "GT", "GY", "HN",
  "HT", "JM", "MX", "NI", "PA", "PE", "PR", "PY", "SR", "SV", "TT", "UY", "VE",
] as const;
export type InstitutoCountry = (typeof INSTITUTO_COUNTRIES)[number];

/** The ten program themes, numbered 1..10 in display order. */
export const THEME_IDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;
export type ThemeId = (typeof THEME_IDS)[number];

export interface InstitutoContent {
  lang: InstitutoLang;
  version: 1;
  program: {
    kicker: string;
    title: string;
    titleEmphasis: string;
    lede: string;
    meta: string[];
  };
  gap: {
    kicker: string;
    title: string;
    body: string;
    threshold: 60;
    max: 100;
    leaders: Array<{ country: string; label: string; value: number }>;
    restLabel: string;
    source: { label: string; url: string };
  };
  themes: {
    title: string;
    crossCutting: { title: string; body: string };
    items: Array<{ n: number; title: string; blurb: string; questions: string[] }>;
  };
  flywheel: {
    title: string;
    steps: Array<{ n: number; verb: string; body: string }>;
  };
  cycle: {
    title: string;
    online: string;
    items: Array<{ qty: string; label: string; body: string }>;
  };
  timeline: {
    title: string;
    start: string;
    end: string;
    phases: Array<{
      id: string;
      label: string;
      start: string;
      end: string;
      body: string;
      milestone?: { start: string; end: string; label: string; place: string };
    }>;
  };
  join: {
    kicker: string;
    title: string;
    lede: string;
    closingTitle: string;
    closingBody: string;
  };
}

/**
 * Body of POST /api/investigacion/join: the research-intake payload
 * (schema ia-research-intake-v3, validated strictly by validateSubmission)
 * plus the landing's envelope. `website` is a honeypot: always send it empty.
 */
export type IntakeRequest = IntakePayload & { website: string; lang: InstitutoLang };

export type IntakeResponse =
  /** Only when the row is stored: new (duplicate:false) or already there for this submission_id (duplicate:true). */
  | { ok: true; persisted: true; duplicate: boolean; submittedAt: string }
  /** Honeypot filled: a plain 200 for the bot; nothing stored, so never persisted:true. The client treats it as not saved. */
  | { ok: true; persisted: false }
  /** fields: payload key → Spanish message from the shared validator. */
  | { ok: false; error: "invalid"; fields: Record<string, string> }
  /** not_stored (503): DB failure or timeout; keep the answers and retry with the same submission_id. */
  | {
      ok: false;
      error: "locked" | "bad_origin" | "body_too_large" | "rate_limited" | "not_stored" | "bad_request" | "server_misconfigured";
      retryAfterSec?: number;
    };

/** GET /api/investigacion/access. */
export interface AccessStatus {
  unlocked: boolean;
  /** False when the gate is not configured on this deployment. */
  available: boolean;
  expiresAt: string | null;
}
