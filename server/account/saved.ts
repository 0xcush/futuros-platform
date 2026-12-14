// saved_item kinds and payload shapes. Shapes mirror the
// localStorage structures they replace so the client migration is a straight
// copy; everything else is refused.

import { SAVED_KINDS, type SavedKind } from "./types.js";

export const SINGLETON_KINDS: ReadonlySet<SavedKind> = new Set<SavedKind>(["watchlist", "compare_pilots", "compare_personas"]);
export const MAX_SAVED_PER_KIND = 200;
export const MAX_SAVED_PAYLOAD_BYTES = 16_384;
const MAX_NAME = 80;

const ISO3_RE = /^[A-Z]{3}$/;
const PILOT_SLUG_RE = /^[a-z0-9-]{1,120}$/;
const PERSONA_ID_RE = /^[a-z0-9_-]{1,120}$/i;
const SEARCH_KEY_RE = /^[a-z_]{1,20}$/;

type Ok = { ok: true; kind: SavedKind; name: string; payload: unknown };
type Err = { ok: false; reason: string };
const err = (reason: string): Err => ({ ok: false, reason });

function isObj(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}
function isErr(v: unknown): v is Err {
  return isObj(v) && v.ok === false;
}

function strList(v: unknown, re: RegExp, max: number, label: string): string[] | Err {
  if (!Array.isArray(v)) return err(`${label} must be an array`);
  const out: string[] = [];
  for (const x of v) {
    if (typeof x !== "string" || !re.test(x)) return err(`${label} entry invalid: ${String(x).slice(0, 40)}`);
    if (!out.includes(x)) out.push(x);
  }
  if (out.length > max) return err(`${label} max ${max}`);
  return out;
}

export function shapeSavedPayload(kind: SavedKind, payload: unknown): { ok: true; payload: unknown } | Err {
  if (!isObj(payload)) return err("payload must be an object");
  let raw = "";
  try {
    raw = JSON.stringify(payload) ?? "";
  } catch {
    return err("payload not serialisable");
  }
  if (new TextEncoder().encode(raw).length > MAX_SAVED_PAYLOAD_BYTES) return err(`payload exceeds ${MAX_SAVED_PAYLOAD_BYTES} bytes`);

  switch (kind) {
    case "watchlist": {
      const isos = strList(payload.isos, ISO3_RE, 25, "isos");
      return isErr(isos) ? isos : { ok: true, payload: { isos } };
    }
    case "compare_pilots": {
      const slugs = strList(payload.slugs, PILOT_SLUG_RE, 3, "slugs");
      return isErr(slugs) ? slugs : { ok: true, payload: { slugs } };
    }
    case "compare_personas": {
      const ids = strList(payload.ids, PERSONA_ID_RE, 4, "ids");
      return isErr(ids) ? ids : { ok: true, payload: { ids } };
    }
    case "explore_view": {
      if (!isObj(payload.search)) return err("search must be an object");
      const search: Record<string, string> = {};
      const entries = Object.entries(payload.search);
      if (entries.length > 20) return err("search max 20 entries");
      for (const [k, v] of entries) {
        if (!SEARCH_KEY_RE.test(k)) return err(`search key invalid: ${k.slice(0, 20)}`);
        if (typeof v !== "string" || v.length > 500) return err(`search value invalid for ${k}`);
        search[k] = v;
      }
      return { ok: true, payload: { search } };
    }
    case "portfolio": {
      const ids = strList(payload.ids, PILOT_SLUG_RE, 8, "ids");
      if (isErr(ids)) return ids;
      if (ids.length === 0) return err("ids must not be empty");
      const savedAt = typeof payload.saved_at === "string" ? new Date(payload.saved_at) : null;
      if (!savedAt || Number.isNaN(savedAt.getTime())) return err("saved_at must be an ISO date");
      return { ok: true, payload: { ids, saved_at: savedAt.toISOString() } };
    }
  }
}

function shapeName(kind: SavedKind, raw: unknown): string | Err {
  const name = typeof raw === "string" ? raw.trim() : "";
  if (SINGLETON_KINDS.has(kind)) return name.slice(0, MAX_NAME);
  if (!name) return err("name is required");
  if (name.length > MAX_NAME) return err(`name max ${MAX_NAME} chars`);
  return name;
}

export function validateSavedInput(raw: unknown): Ok | Err {
  if (!isObj(raw)) return err("body must be an object");
  const kind = raw.kind;
  if (typeof kind !== "string" || !(SAVED_KINDS as readonly string[]).includes(kind)) return err(`unknown kind: ${String(kind)}`);
  const k = kind as SavedKind;
  const name = shapeName(k, raw.name);
  if (isErr(name)) return name;
  const p = shapeSavedPayload(k, raw.payload);
  if (!p.ok) return p;
  return { ok: true, kind: k, name, payload: p.payload };
}

export function validateSavedPatch(kind: SavedKind, raw: unknown): { ok: true; patch: { name?: string; payload?: unknown } } | Err {
  if (!isObj(raw)) return err("body must be an object");
  const patch: { name?: string; payload?: unknown } = {};
  if ("name" in raw) {
    const name = shapeName(kind, raw.name);
    if (isErr(name)) return name;
    patch.name = name;
  }
  if ("payload" in raw) {
    const p = shapeSavedPayload(kind, raw.payload);
    if (!p.ok) return p;
    patch.payload = p.payload;
  }
  if (!("name" in patch) && !("payload" in patch)) return err("nothing to update");
  return { ok: true, patch };
}
