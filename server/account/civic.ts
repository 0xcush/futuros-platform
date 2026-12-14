// civic_action kinds, targets and payload shapes. The
// display name is assigned here from the user row — the client never names
// itself — and the email is never part of any payload.

import { EXPECTED_LEN } from "../consensus/store.js";
import { CIVIC_KINDS, type CivicKind, type CivicRow, type CivicTallyRow } from "./types.js";

export const ONE_PER_PERSON: ReadonlySet<CivicKind> = new Set<CivicKind>(["vote", "consensus", "qvote"]);
export const TARGET_RE = /^(proposal|amendment|pilot|consenso):[A-Za-z0-9._-]{1,120}$/;
export const CONSENSO_TARGET = "consenso:latam-2035";
export const CONSENSUS_VECTOR_RE = new RegExp(`^[adp]{${EXPECTED_LEN}}$`);
const TEXT_MIN = 3;
const TEXT_MAX = 2000;

type Ok = { ok: true; kind: CivicKind; target: string; payload: Record<string, unknown> };
type Err = { ok: false; reason: string };
const err = (reason: string): Err => ({ ok: false, reason });

function isObj(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

export function displayNameFor(user: { id: string; name: string | null }): string {
  const n = (user.name ?? "").trim();
  return n ? n.slice(0, 80) : "Participante";
}

function shapeText(v: unknown): string | Err {
  if (typeof v !== "string") return err("text must be a string");
  const t = v.trim();
  if (t.length < TEXT_MIN) return err(`text min ${TEXT_MIN} chars`);
  if (t.length > TEXT_MAX) return err(`text max ${TEXT_MAX} chars`);
  return t;
}

export function parseCivicWrite(body: unknown, user: { id: string; name: string | null }): Ok | Err {
  if (!isObj(body)) return err("body must be an object");
  const kind = body.kind;
  if (typeof kind !== "string" || !(CIVIC_KINDS as readonly string[]).includes(kind)) return err(`unknown kind: ${String(kind)}`);
  const target = typeof body.target === "string" ? body.target : "";
  if (!TARGET_RE.test(target)) return err("target must be <namespace>:<id>");
  const ns = target.split(":")[0];
  const p = isObj(body.payload) ? body.payload : {};
  const k = kind as CivicKind;

  switch (k) {
    case "vote": {
      if (ns === "proposal") {
        if (p.value !== "support" && p.value !== "concern" && p.value !== "oppose") return err("vote.value must be support|concern|oppose");
        return { ok: true, kind: k, target, payload: { value: p.value } };
      }
      if (ns === "amendment") {
        if (p.value !== "endorse") return err("amendment vote.value must be endorse");
        return { ok: true, kind: k, target, payload: { value: "endorse" } };
      }
      return err("vote target must be proposal:* or amendment:*");
    }
    case "qvote": {
      if (ns !== "pilot") return err("qvote target must be pilot:*");
      if (p.value !== 1) return err("qvote.value must be 1");
      return { ok: true, kind: k, target, payload: { value: 1 } };
    }
    case "consensus": {
      if (target !== CONSENSO_TARGET) return err(`consensus target must be ${CONSENSO_TARGET}`);
      if (typeof p.votes !== "string" || !CONSENSUS_VECTOR_RE.test(p.votes)) return err(`consensus.votes must be ${EXPECTED_LEN} chars of a|d|p`);
      return { ok: true, kind: k, target, payload: { votes: p.votes } };
    }
    case "amendment": {
      if (ns !== "proposal") return err("amendment target must be proposal:*");
      const text = shapeText(p.text);
      if (typeof text !== "string") return text;
      return { ok: true, kind: k, target, payload: { text, display_name: displayNameFor(user) } };
    }
    case "comment": {
      if (ns !== "proposal") return err("comment target must be proposal:*");
      const text = shapeText(p.text);
      if (typeof text !== "string") return text;
      // org_name stays null until comments get a per-comment org opt-in.
      return { ok: true, kind: k, target, payload: { text, display_name: displayNameFor(user), org_name: null } };
    }
  }
}

export function parseCivicEdit(body: unknown): { ok: true; id: string; text: string } | Err {
  if (!isObj(body)) return err("body must be an object");
  if (typeof body.id !== "string" || !body.id) return err("id is required");
  const p = isObj(body.payload) ? body.payload : {};
  const text = shapeText(p.text);
  if (typeof text !== "string") return text;
  return { ok: true, id: body.id, text };
}

export interface VoteCounts {
  support: number;
  concern: number;
  oppose: number;
}

export function votesFromTally(rows: CivicTallyRow[]): VoteCounts {
  const c: VoteCounts = { support: 0, concern: 0, oppose: 0 };
  for (const r of rows) if (r.value === "support" || r.value === "concern" || r.value === "oppose") c[r.value] += r.n;
  return c;
}

/** Group a SQL tally by target; `count` is every live row on the target. */
export function summaryFromTally(rows: CivicTallyRow[]): Record<string, VoteCounts & { count: number }> {
  const out: Record<string, VoteCounts & { count: number }> = {};
  for (const r of rows) {
    const t = (out[r.target_id] ??= { support: 0, concern: 0, oppose: 0, count: 0 });
    t.count += r.n;
    if (r.value === "support" || r.value === "concern" || r.value === "oppose") t[r.value] += r.n;
  }
  return out;
}

export interface PublicCivicRow {
  id: string;
  kind: CivicKind;
  target: string;
  payload: Record<string, unknown>;
  created_at: string;
  mine: boolean;
  endorsements?: number;
  endorsed_by_me?: boolean;
  /** The caller's own endorsement row, so the client can withdraw it without another fetch. */
  my_endorsement_id?: string | null;
}

export function publicCivicRow(row: CivicRow, meId: string): PublicCivicRow {
  return { id: row.id, kind: row.kind, target: row.target_id, payload: row.payload, created_at: row.created_at, mine: row.user_id === meId };
}
