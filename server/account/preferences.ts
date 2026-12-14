// Server-side allowlist for user_preference. Every value is
// re-shaped, never stored verbatim: a tampered localStorage blob migrated from
// the client cannot smuggle arbitrary JSON into the row.

import type { PreferenceEntry } from "./types.js";

export const PREFERENCE_KEYS = ["lang", "ui", "chat_model", "tour", "pwa_install_dismissed"] as const;
export type PreferenceKey = (typeof PREFERENCE_KEYS)[number];
export const MAX_PREFERENCE_BYTES = 4096;

export function isPreferenceKey(k: unknown): k is PreferenceKey {
  return typeof k === "string" && (PREFERENCE_KEYS as readonly string[]).includes(k);
}

type Ok = { ok: true; value: unknown };
type Err = { ok: false; reason: string };
const err = (reason: string): Err => ({ ok: false, reason });

const CHAT_MODEL_RE = /^[a-z0-9._/-]{1,100}$/i;
const TOUR_STEP_RE = /^[a-z0-9_-]{1,64}$/i;
const VERSION_RE = /^[0-9]{1,8}$/;

function isObj(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

function shapeLang(v: unknown): Ok | Err {
  return v === "es" || v === "en" || v === "pt" ? { ok: true, value: v } : err("lang must be es|en|pt");
}

function shapeUi(v: unknown): Ok | Err {
  if (!isObj(v)) return err("ui must be an object");
  const out: Record<string, unknown> = {};
  if ("haptics" in v) {
    if (typeof v.haptics !== "boolean") return err("ui.haptics must be boolean");
    out.haptics = v.haptics;
  }
  if ("reducedMotionOverride" in v) {
    const r = v.reducedMotionOverride;
    if (r !== "system" && r !== "on" && r !== "off") return err("ui.reducedMotionOverride must be system|on|off");
    out.reducedMotionOverride = r;
  }
  return { ok: true, value: out };
}

function shapeChatModel(v: unknown): Ok | Err {
  return typeof v === "string" && CHAT_MODEL_RE.test(v) ? { ok: true, value: v } : err("chat_model must match " + CHAT_MODEL_RE.source);
}

function shapeTour(v: unknown): Ok | Err {
  if (!isObj(v)) return err("tour must be an object");
  const out: Record<string, unknown> = {};
  if ("seen_version" in v) {
    if (typeof v.seen_version !== "string" || !VERSION_RE.test(v.seen_version)) return err("tour.seen_version must be a digit string");
    out.seen_version = v.seen_version;
  }
  if ("resume_at" in v) {
    if (v.resume_at !== null && (typeof v.resume_at !== "string" || !TOUR_STEP_RE.test(v.resume_at))) return err("tour.resume_at must be a step id or null");
    out.resume_at = v.resume_at;
  }
  if ("soft_closed" in v) {
    if (typeof v.soft_closed !== "boolean") return err("tour.soft_closed must be boolean");
    out.soft_closed = v.soft_closed;
  }
  if ("coach_seen_version" in v) {
    if (typeof v.coach_seen_version !== "string" || !VERSION_RE.test(v.coach_seen_version)) return err("tour.coach_seen_version must be a digit string");
    out.coach_seen_version = v.coach_seen_version;
  }
  return { ok: true, value: out };
}

function shapePwa(v: unknown): Ok | Err {
  return typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= Number.MAX_SAFE_INTEGER
    ? { ok: true, value: v }
    : err("pwa_install_dismissed must be a non-negative integer (epoch ms)");
}

export function validatePreference(key: string, value: unknown): Ok | Err {
  if (!isPreferenceKey(key)) return err(`unknown preference key: ${key}`);
  // Size check on the RAW value first so a 200 KB blob is refused before shaping.
  let raw = "";
  try {
    raw = JSON.stringify(value) ?? "";
  } catch {
    return err("value is not JSON-serialisable");
  }
  if (new TextEncoder().encode(raw).length > MAX_PREFERENCE_BYTES) return err(`value exceeds ${MAX_PREFERENCE_BYTES} bytes`);
  switch (key) {
    case "lang":
      return shapeLang(value);
    case "ui":
      return shapeUi(value);
    case "chat_model":
      return shapeChatModel(value);
    case "tour":
      return shapeTour(value);
    case "pwa_install_dismissed":
      return shapePwa(value);
  }
}

export function validatePreferenceEntries(raw: unknown): {
  accepted: PreferenceEntry[];
  rejected: Array<{ key: string; reason: string }>;
} {
  const accepted = new Map<string, unknown>();
  const rejected: Array<{ key: string; reason: string }> = [];
  if (!Array.isArray(raw)) return { accepted: [], rejected: [{ key: "?", reason: "entries must be an array" }] };
  for (const item of raw) {
    if (!isObj(item) || typeof item.key !== "string") {
      rejected.push({ key: "?", reason: "entry must be { key, value }" });
      continue;
    }
    const r = validatePreference(item.key, item.value);
    if (r.ok) accepted.set(item.key, r.value); // last write wins, like the DB upsert
    else rejected.push({ key: item.key, reason: r.reason });
  }
  return { accepted: [...accepted].map(([key, value]) => ({ key, value })), rejected };
}
