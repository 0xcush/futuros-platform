// Outreach roster — name / institution / campaign on hop-identified persons.
//
// LOCKED STORE: Vercel/server env OUTREACH_ROSTER = one JSON object
// `{ "<opaque-token>": { name?, institution?, email?, campaign?, internal? } }`.
// Lives with Data, never in the repo. Email is a person property only — it is
// never the distinct_id (the token is).

import { isOpaqueOutreachToken } from "./redirects.js";

export interface RosterEntry {
  name?: string;
  institution?: string;
  email?: string;
  campaign?: string;
  internal?: boolean;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function clip(value: unknown, max: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const t = value.trim().slice(0, max);
  return t || undefined;
}

export function parseRosterEntry(raw: unknown): RosterEntry | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const emailRaw = clip(o.email, 200);
  const entry: RosterEntry = {
    ...(clip(o.name, 80) ? { name: clip(o.name, 80) } : {}),
    ...(clip(o.institution, 120) ? { institution: clip(o.institution, 120) } : {}),
    ...(emailRaw && EMAIL_RE.test(emailRaw) ? { email: emailRaw.toLowerCase() } : {}),
    ...(clip(o.campaign, 80) ? { campaign: clip(o.campaign, 80) } : {}),
    ...(o.internal === true ? { internal: true } : {}),
  };
  return Object.keys(entry).length ? entry : null;
}

export function parseOutreachRoster(raw: string | undefined): Map<string, RosterEntry> {
  const out = new Map<string, RosterEntry>();
  if (!raw || !raw.trim()) return out;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return out;
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (!isOpaqueOutreachToken(key)) continue;
      const entry = parseRosterEntry(value);
      if (entry) out.set(key, entry);
    }
  } catch {
    return out;
  }
  return out;
}

export function rosterForToken(
  token: string,
  env: Record<string, string | undefined> = process.env,
): RosterEntry | null {
  if (!isOpaqueOutreachToken(token)) return null;
  return parseOutreachRoster(env.OUTREACH_ROSTER).get(token) ?? null;
}

/** Person properties written on hop $identify. Token is the distinct_id. */
export function rosterPersonProperties(token: string, entry: RosterEntry | null): Record<string, unknown> {
  const props: Record<string, unknown> = {
    outreach_token: token,
    identify_reason: "hop_mint",
  };
  if (!entry) return props;
  if (entry.name) props.name = entry.name;
  if (entry.institution) props.institution = entry.institution;
  if (entry.email) props.email = entry.email;
  if (entry.campaign) props.campaign = entry.campaign;
  if (entry.internal) {
    props.internal = true;
    props.$internal_or_test_user = true;
  }
  return props;
}
