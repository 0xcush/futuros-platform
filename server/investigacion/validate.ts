// Request helpers for POST /api/investigacion/join (the research intake) and
// the admin PATCH body. The intake answers themselves are validated by the
// shared, strict validateSubmission (server/research-intake/ia-research-intake.ts);
// this file only splits off the two envelope keys the landing sends around the
// payload: `website` (honeypot) and `lang` (page language).

import { INSTITUTO_LANGS, type InstitutoLang } from "../../src/lib/instituto-content.js";

const CONTROL_RE = /[\u0000-\u001f\u007f]+/g;
const MULTILINE_CONTROL_RE = /[\u0000-\u0009\u000b-\u001f\u007f]+/g;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Single line: control chars → space, runs of whitespace collapsed, trimmed. No cap. */
export function line(v: unknown): string {
  return typeof v === "string" ? v.replace(CONTROL_RE, " ").replace(/\s+/g, " ").trim() : "";
}

/** Multi-line: \r\n → \n, every other control char → space, trimmed. No cap. */
export function multiline(v: unknown): string {
  return typeof v === "string" ? v.replace(/\r\n?/g, "\n").replace(MULTILINE_CONTROL_RE, " ").trim() : "";
}

export const APPLICANT_STATUSES = ["new", "contacted", "in_conversation", "confirmed", "declined"] as const;
export type ApplicantStatus = (typeof APPLICANT_STATUSES)[number];

/** Keys the landing sends next to the intake payload. Everything else goes to validateSubmission. */
export const ENVELOPE_KEYS = ["website", "lang"] as const;

export type Envelope =
  | { ok: true; honeypot: boolean; lang: InstitutoLang; payload: Record<string, unknown> }
  | { ok: false; fields: Record<string, string> };

/**
 * Split the POST body into the envelope (honeypot, lang) and the intake payload.
 * A filled honeypot wins over everything else. The payload keeps every other own
 * key, "__proto__" included (Object.fromEntries defines it as an own property),
 * so the strict validator still sees and rejects it.
 */
export function splitEnvelope(body: unknown): Envelope {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { ok: false, fields: { body: "invalid" } };
  const b = body as Record<string, unknown>;
  const own = (k: string) => Object.prototype.hasOwnProperty.call(b, k);
  const website = own("website") ? b.website : undefined;
  const honeypot = typeof website === "string" ? website.trim() !== "" : website != null;

  let lang: InstitutoLang = "es";
  const rawLang = own("lang") ? b.lang : undefined;
  if (!honeypot && rawLang !== undefined && rawLang !== null && rawLang !== "") {
    if (typeof rawLang === "string" && (INSTITUTO_LANGS as readonly string[]).includes(rawLang)) lang = rawLang as InstitutoLang;
    else return { ok: false, fields: { lang: "invalid" } };
  }

  const payload = Object.fromEntries(
    Object.entries(b).filter(([k]) => !(ENVELOPE_KEYS as readonly string[]).includes(k)),
  );
  return { ok: true, honeypot, lang, payload };
}

export interface ApplicantPatch {
  id: string;
  status?: ApplicantStatus;
  teamNotes?: string;
}

export function validatePatch(body: unknown): { ok: true; patch: ApplicantPatch } | { ok: false } {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { ok: false };
  const b = body as Record<string, unknown>;
  const id = line(b.id);
  if (!UUID_RE.test(id)) return { ok: false };
  const patch: ApplicantPatch = { id: id.toLowerCase() };
  if (b.status !== undefined) {
    if (typeof b.status !== "string" || !(APPLICANT_STATUSES as readonly string[]).includes(b.status)) return { ok: false };
    patch.status = b.status as ApplicantStatus;
  }
  if (b.teamNotes !== undefined) {
    if (typeof b.teamNotes !== "string") return { ok: false };
    const notes = multiline(b.teamNotes);
    if (notes.length > 4000) return { ok: false };
    patch.teamNotes = notes;
  }
  if (patch.status === undefined && patch.teamNotes === undefined) return { ok: false };
  return { ok: true, patch };
}

export function isApplicantStatus(v: unknown): v is ApplicantStatus {
  return typeof v === "string" && (APPLICANT_STATUSES as readonly string[]).includes(v);
}
