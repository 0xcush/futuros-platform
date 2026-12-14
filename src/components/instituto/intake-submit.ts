// Client submit logic for the research intake in section VII of /investigacion,
// kept out of the component so the rules are unit-testable without a DOM:
//   - one request per action: a second submit while one is in flight is refused;
//   - one submission_id per intake, reused on every retry until it is saved (the
//     server stores at most one row per id, investigacion_intake.submission_id
//     UNIQUE); once saved the id is discarded and the next intake in the same
//     page session (another person, after Salir, after a relock) gets a fresh one;
//   - "saved" only when the API answers 200 with ok + persisted === true
//     (a duplicate of an earlier save also counts as saved);
//   - 401 is "locked" (the unlock cookie expired: re-enter the password, keep
//     the answers, send again with the same id);
//   - a body over the server cap (UTF-8 bytes, measured before sending) or a 413
//     is "too_large": the participant shortens the longest answers;
//   - every other outcome is "failed" and the caller keeps the form values.
// fetch is injected. Nothing here logs, stores or tracks field values.

import {
  buildPayload,
  FORM_COPY,
  INTAKE_BODY_MAX_BYTES,
  rankingErrors,
  UI_FIELD_ORDER,
  validateForm,
  type FormState,
  type UiFieldKey,
} from "@server/research-intake/ia-research-intake";
import type { InstitutoLang, IntakeRequest } from "@/lib/instituto-content";

export const ENDPOINT = "/api/investigacion/join";

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export type FieldErrors = Partial<Record<UiFieldKey, string>>;

export type SubmitOutcome =
  | { kind: "saved"; submission_id: string; submitted_at: string; duplicate: boolean }
  | { kind: "invalid"; errors: FieldErrors }
  | { kind: "locked" }
  | { kind: "too_large" }
  | { kind: "failed" }
  | { kind: "busy" };

export interface Submitter {
  /** The id the next submit sends; it changes only after a save. */
  readonly submissionId: string;
  readonly inFlight: boolean;
  /** `website` is the hidden honeypot input's current value, sent as is. */
  submit(state: FormState, lang: InstitutoLang, website?: string): Promise<SubmitOutcome>;
}

function hasErrors(errors: FieldErrors): boolean {
  return Object.keys(errors).length > 0;
}

function defaultId(): string {
  return crypto.randomUUID();
}

/** The POST body: the v3 payload plus the landing's envelope (the honeypot input's value, page language). */
export function intakeRequest(state: FormState, submissionId: string, lang: InstitutoLang, website = ""): IntakeRequest {
  return { ...buildPayload(state, submissionId), website, lang };
}

/** UTF-8 size of a request body, in bytes (what the server's cap counts). */
export function bodyBytes(body: string): number {
  return new TextEncoder().encode(body).length;
}

const UI_KEYS = new Set<string>(UI_FIELD_ORDER);

/** Map a 400 field map (payload keys) onto form fields. Unknown keys are dropped. */
export function serverFieldErrors(fields: unknown): FieldErrors {
  const out: FieldErrors = {};
  if (!fields || typeof fields !== "object" || Array.isArray(fields)) return out;
  for (const [k, v] of Object.entries(fields as Record<string, unknown>)) {
    if (typeof v !== "string" || v === "") continue;
    const msg = v.slice(0, 300);
    if (k === "vertical_choices") out.vertical_choice_1 ??= msg;
    else if (UI_KEYS.has(k)) out[k as UiFieldKey] = msg;
  }
  return out;
}

/**
 * Create the per-page-session submitter. The first id is `submissionId` or a
 * fresh `newId()` (crypto.randomUUID() by default). It is reused on every retry
 * and replaced by a new one right after a save, so two intakes sent in one page
 * session never share an id.
 */
export function createSubmitter(opts: {
  fetch: FetchLike;
  submissionId?: string;
  newId?: () => string;
  maxBytes?: number;
}): Submitter {
  const newId = opts.newId ?? defaultId;
  const maxBytes = opts.maxBytes ?? INTAKE_BODY_MAX_BYTES;
  let submissionId = opts.submissionId ?? newId();
  let inFlight = false;

  async function submit(state: FormState, lang: InstitutoLang, website = ""): Promise<SubmitOutcome> {
    // Synchronous guard: set before the first await so a double click within
    // the same tick cannot start a second request.
    if (inFlight) return { kind: "busy" };
    const errors = validateForm(state);
    if (hasErrors(errors)) return { kind: "invalid", errors };

    const id = submissionId;
    const body = JSON.stringify(intakeRequest(state, id, lang, website));
    if (bodyBytes(body) > maxBytes) return { kind: "too_large" };

    inFlight = true;
    try {
      const res = await opts.fetch(ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body,
      });
      if (res.status === 401) return { kind: "locked" };
      if (res.status === 413) return { kind: "too_large" };
      let data: unknown;
      try {
        data = await res.json();
      } catch {
        return { kind: "failed" };
      }
      if (!data || typeof data !== "object") return { kind: "failed" };
      const d = data as Record<string, unknown>;
      if (res.status === 400 && d.error === "invalid") {
        const fieldErrors = serverFieldErrors(d.fields);
        return hasErrors(fieldErrors) ? { kind: "invalid", errors: fieldErrors } : { kind: "failed" };
      }
      if (res.status !== 200) return { kind: "failed" };
      if (d.ok !== true || d.persisted !== true) return { kind: "failed" };
      // Saved: this id is spent. The next intake in this page session gets its own.
      submissionId = newId();
      return {
        kind: "saved",
        submission_id: id,
        submitted_at: typeof d.submittedAt === "string" ? d.submittedAt : "",
        duplicate: d.duplicate === true,
      };
    } catch {
      return { kind: "failed" };
    } finally {
      inFlight = false;
    }
  }

  return {
    get submissionId() {
      return submissionId;
    },
    get inFlight() {
      return inFlight;
    },
    submit,
  };
}

/**
 * Errors shown while the participant edits, before any submit attempt: the
 * ranking rules (duplicate, 3ª without 2ª), other-interests overlap / too many,
 * and "Ninguna" combined with other restrictions. These follow a change the
 * participant just made, so they appear at once; nothing is cleared for them.
 * "Required" messages wait for the first submit attempt.
 */
export function liveErrors(state: FormState): FieldErrors {
  const E = FORM_COPY.errors;
  const out: FieldErrors = {
    ...rankingErrors(state.vertical_choice_1, state.vertical_choice_2, state.vertical_choice_3),
  };
  const all = validateForm(state);
  if (all.other_verticals === E.otherOverlapsRanking || all.other_verticals === E.otherTooMany) {
    out.other_verticals = all.other_verticals;
  }
  if (all.institutional_restrictions === E.noneExclusive) {
    out.institutional_restrictions = all.institutional_restrictions;
  }
  return out;
}

/** Errors in display order (UI_FIELD_ORDER), for the error summary. */
export function orderedErrors(errors: FieldErrors): { key: UiFieldKey; message: string }[] {
  const out: { key: UiFieldKey; message: string }[] = [];
  for (const key of UI_FIELD_ORDER) {
    const message = errors[key];
    if (message) out.push({ key, message });
  }
  return out;
}
