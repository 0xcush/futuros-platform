// gaps.ts — the automatic data-gap ticket (ACT-12).
//
// The ask, in Marcus's words: turn unknown unknowns into known unknowns. When a
// user asks something the corpus cannot answer, saying "no tenemos ese dato" is
// honest but ephemeral: the request ends, the signal dies, and the same hole is
// rediscovered by the next person. The worked example from the call is illegal
// mining in Ecuador, where the honest answer already names SIMAS (Ministerio de
// Ambiente), the SENAGUA annual reports and Mongabay LATAM. His complaint was
// never that the answer was wrong; it was that we RECOMMEND those sources
// instead of having ingested them, and nothing records that we should.
//
// The detection signal already existed and was thrown away every request:
// `ProvenanceTracker.returnedEmpty` (completeness.ts) records the tool keys
// whose call came back with nothing usable, and it is a TRUE corpus-empty
// signal — the handler never records an is_error outcome, so a transport blip
// or a hung origin cannot be mistaken for "the corpus has nothing". This module
// turns that signal into a durable, deduplicated ticket.
//
// Design rules:
//  - NEVER invent a source. A ticket's `candidate_sources` are only URLs an
//    external tool actually returned in the same turn (the model's own web
//    round is the ingestion shortlist) plus the indicator names the baked
//    data-health layer already computes as missing for that cell. If neither
//    exists, the ticket carries no sources and says so.
//  - NEVER persist the user's words. A ticket is the SHAPE of the gap — where
//    the retrieval was aimed (country/pillar), which corpus tools came back
//    empty, which indicators the cell is missing — and every one of those fields
//    is drawn from platform-controlled vocabulary (ISO3 codes, pillar slugs,
//    tool keys, baked indicator labels). The raw question is read to decide
//    whether a turn happened at all and is then DROPPED; no ticket field ever
//    carries it, on write or on read. (The words ARE kept — under a different key
//    and behind a token, in questions.ts. Nothing here can reach that store, and
//    nothing there can reach this surface.) This matters because the ticket's point is
//    to be published: `GET /api/backlog` is unauthenticated and `/vacios`
//    renders it to the public, so anything a ticket carries is a thing the user
//    published without being asked. The consent posture of the Fideicomiso de
//    Datos pillar has to hold for the people using the chat, not only for the
//    institutions contributing to it. `/vacios` composes its human-readable
//    line from country + pillar at render time instead.
//  - Honest when unconfigured (the api/intake.ts pattern): with no Upstash env
//    the ticket is still detected, still reported to the client, and held in a
//    bounded in-memory ring for this instance. We return persisted:false rather
//    than pretending it reached the shared backlog.
//  - Never throws, never blocks the answer. Recording is best-effort and racing
//    a short timeout: a slow store must not eat the terminal `done` event.

import type { ProvenanceTracker } from "../chat/completeness.js";
import type { ChatCitation } from "../chat/types.js";
import { NOT_A_GAP } from "../chat/empty-note.js";
import { readUpstashEnv, upstashConfigured, type UpstashEnv } from "../trust/store.js";

/** Append-only list of gap tickets, and the hash of dedupe counters. */
export const GAPS_KEY = "backlog:gaps:v1";
export const GAPS_COUNT_KEY = "backlog:gaps:hits:v1";
/** Hard ceiling on the dedupe hash so a hostile query loop cannot grow Redis. */
const MAX_GAP_KEYS = 50_000;
/** Upstash must never delay the terminal `done`. */
const STORE_TIMEOUT_MS = 1_500;

export interface GapTicket {
  /** Stable dedupe id: the same question shape re-raises the same ticket. */
  id: string;
  created_at: string;
  /** BCP-47-ish language tag of the turn. Not user text: it is the UI language
   *  the client was in, and it tells the ingestion lane which language the
   *  source material should be sourced in. */
  lang: string;
  /** Where the retrieval was aimed, when the tracker could derive it. */
  country?: string;
  pillar?: string;
  /** SPA route the question was asked from, when the client sent one. */
  route?: string;
  /** Tool keys that came back empty, e.g. "get_dataset:regulation". */
  empty: string[];
  /** Primary sources worth ingesting. ONLY real URLs an external tool returned
   *  in this turn — never a source the model named from memory. */
  candidate_sources: Array<{ title: string; url: string; source: string; date?: string }>;
  /** Indicator labels the baked data-health layer already flags as missing for
   *  this cell relative to its peers. Derived, not invented. */
  missing_indicators?: string[];
}

// NOT_A_GAP — which tools' emptiness counts as a corpus gap — now lives in
// server/chat/empty-note.ts, because the same vocabulary decides which NOTE the
// model reads when a tool comes back empty. One definition, two readers: if the
// ticket and the model's instruction could disagree about what "empty" means,
// the platform would be back to filing a gap while the answer invents past it.

/** Slug-safe token for the dedupe id. */
const tok = (s: string): string =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40) || "x";

/** Deterministic 32-bit hash (FNV-1a) — the gap id must be stable across
 *  instances and deploys so the dedupe counter accumulates. */
function hash32(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

export interface DetectGapInput {
  tracker: ProvenanceTracker;
  question: string;
  lang: string;
  target: { country?: string; pillar?: string };
  route?: string;
  /** Citations from THIS turn flagged external (web-…): the shortlist. */
  externalCitations?: ReadonlyArray<ChatCitation | null | undefined>;
  /** Indicator labels the data-health layer reports missing for the cell. */
  missingIndicators?: string[];
}

/** Build a ticket from a finished request, or null when there is no gap.
 *
 *  A gap requires (a) at least one CORPUS tool that came back empty, and (b) a
 *  question to attach it to. It deliberately does NOT require an unsubstantive
 *  answer: the most valuable tickets come from answers that were good overall
 *  and had one hole in them. Pure. */
export function detectGap(input: DetectGapInput): GapTicket | null {
  // Read only to establish that a real user turn produced this retrieval: a
  // blank question means there is nothing to describe and no gap to file. The
  // text is deliberately NOT carried into the ticket — see the privacy rule in
  // the module header. Everything the ticket keeps below is platform vocabulary.
  if (!(input.question ?? "").trim()) return null;

  const empty = [...input.tracker.returnedEmpty]
    .filter((k) => !NOT_A_GAP.has(k.split(":")[0]) && !NOT_A_GAP.has(k))
    .sort();
  if (!empty.length) return null;

  const country = input.target.country;
  const pillar = input.target.pillar;
  // The dedupe key is the SHAPE of the gap (where it is and what was missing),
  // not the wording: two people asking the same hole in different words must
  // increment one ticket rather than filing two.
  const id = `gap-${tok(country ?? "reg")}-${tok(pillar ?? "any")}-${hash32(empty.join("|"))}`;

  const candidate_sources: GapTicket["candidate_sources"] = [];
  const seen = new Set<string>();
  for (const c of input.externalCitations ?? []) {
    // Require an http(s) scheme: these URLs come from model-steerable external
    // web-tool citations and are rendered as clickable anchors on the trusted
    // public /vacios page. A non-http(s) url (javascript:, data:, …) has no place
    // there — drop it rather than pin it by first-sighting dedupe.
    if (!c || c.external !== true || !c.url || !/^https?:\/\//i.test(c.url) || seen.has(c.url)) continue;
    seen.add(c.url);
    candidate_sources.push({
      title: (c.title ?? "").slice(0, 200),
      url: c.url.slice(0, 500),
      source: (c.source ?? "").slice(0, 120),
      ...(c.year ? { date: String(c.year) } : c.retrieved_at ? { date: c.retrieved_at } : {}),
    });
    if (candidate_sources.length >= 5) break;
  }

  const missing = (input.missingIndicators ?? []).filter((s) => typeof s === "string" && s.trim()).slice(0, 8);

  return {
    id,
    created_at: new Date().toISOString(),
    lang: (input.lang || "es").slice(0, 5),
    ...(country ? { country } : {}),
    ...(pillar ? { pillar } : {}),
    ...(input.route ? { route: input.route.slice(0, 120) } : {}),
    empty,
    candidate_sources,
    ...(missing.length ? { missing_indicators: missing } : {}),
  };
}

/* ── sink ─────────────────────────────────────────────────────────────────── */

/** Bounded in-memory fallback: keeps the capability observable on a deployment
 *  with no Upstash env (and in tests) without ever growing without bound. */
const MEMORY_LIMIT = 200;
const memory: GapTicket[] = [];
const memoryHits = new Map<string, number>();

/** Test/ops seam: the tickets this instance holds, newest first. */
export function memoryGaps(): GapTicket[] {
  return [...memory].reverse();
}
export function resetMemoryGaps(): void {
  memory.length = 0;
  memoryHits.clear();
}

type FetchLike = typeof fetch;

/** One Upstash REST command, bearer-authed, raced against a short timeout so a
 *  slow store degrades to persisted:false instead of delaying the answer. */
async function cmd(e: UpstashEnv, command: (string | number)[], fetchImpl: FetchLike): Promise<unknown> {
  const res = await fetchImpl(e.url!, {
    method: "POST",
    headers: { Authorization: `Bearer ${e.token}`, "Content-Type": "application/json" },
    body: JSON.stringify(command),
    signal: AbortSignal.timeout(STORE_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`upstash ${res.status}`);
  const data = (await res.json()) as { result?: unknown; error?: string };
  if (data && typeof data === "object" && data.error) throw new Error(String(data.error));
  return data?.result;
}

export interface RecordGapResult {
  /** True when the ticket reached the durable store. */
  persisted: boolean;
  /** How many times this gap shape has been raised (including this one). */
  hits: number;
  reason?: string;
}

/** Record a ticket. Increments the dedupe counter and appends the ticket the
 *  FIRST time its shape is seen, so the list stays a list of distinct gaps while
 *  the counter measures demand. Never throws. */
export async function recordGap(
  ticket: GapTicket,
  env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {},
  fetchImpl: FetchLike = fetch,
): Promise<RecordGapResult> {
  const e = readUpstashEnv(env);
  if (!upstashConfigured(e)) {
    const hits = (memoryHits.get(ticket.id) ?? 0) + 1;
    memoryHits.set(ticket.id, hits);
    if (hits === 1) {
      memory.push(ticket);
      if (memory.length > MEMORY_LIMIT) memory.shift();
    }
    return { persisted: false, hits, reason: "store_not_configured" };
  }
  try {
    const size = await cmd(e, ["HLEN", GAPS_COUNT_KEY], fetchImpl);
    if (typeof size === "number" && size >= MAX_GAP_KEYS) return { persisted: false, hits: 0, reason: "backlog_full" };
    const hits = await cmd(e, ["HINCRBY", GAPS_COUNT_KEY, ticket.id, 1], fetchImpl);
    const n = typeof hits === "number" ? hits : 1;
    if (n === 1) await cmd(e, ["RPUSH", GAPS_KEY, JSON.stringify(ticket)], fetchImpl);
    return { persisted: true, hits: n };
  } catch (err) {
    return { persisted: false, hits: 0, reason: err instanceof Error ? err.message : "append_failed" };
  }
}

/** Rebuild a stored row as an ALLOW-LISTED ticket, dropping every field that is
 *  not part of the published shape.
 *
 *  This is the read-side half of the privacy rule, and it is not redundant with
 *  the write side: the store outlives the deploy. Tickets written before the
 *  raw question was dropped are still sitting in Upstash carrying it, and
 *  `readGaps` used to spread the parsed row straight into the response — so
 *  fixing only `detectGap` would leave every historical ticket leaking through
 *  `GET /api/backlog` until the key was manually flushed. Reconstructing the
 *  object field by field (rather than deleting known-bad keys) also means a
 *  field added to the ticket in future cannot reach the public surface by
 *  accident: it has to be added here on purpose. */
function sanitizeTicket(raw: unknown): GapTicket | null {
  if (!raw || typeof raw !== "object") return null;
  const t = raw as Record<string, unknown>;
  if (typeof t.id !== "string" || !t.id) return null;

  const str = (v: unknown, max: number): string | undefined =>
    typeof v === "string" && v.trim() ? v.slice(0, max) : undefined;
  const strList = (v: unknown, max: number, cap: number): string[] =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && !!x.trim()).slice(0, cap).map((x) => x.slice(0, max)) : [];

  const sources: GapTicket["candidate_sources"] = Array.isArray(t.candidate_sources)
    ? t.candidate_sources
        .filter((c): c is Record<string, unknown> => !!c && typeof c === "object")
        // Only http(s) urls survive to the public surface — the store outlives the
        // deploy, so a legacy row carrying a non-http(s) candidate url (or one
        // written before the write-side guard) must not reach the clickable
        // anchors on /vacios. The read side re-enforces the same scheme rule.
        .filter((c) => typeof c.url === "string" && /^https?:\/\//i.test(c.url))
        .slice(0, 5)
        .map((c) => ({
          title: str(c.title, 200) ?? "",
          url: (c.url as string).slice(0, 500),
          source: str(c.source, 120) ?? "",
          ...(str(c.date, 40) ? { date: str(c.date, 40)! } : {}),
        }))
    : [];

  const missing = strList(t.missing_indicators, 120, 8);

  return {
    id: t.id.slice(0, 200),
    created_at: str(t.created_at, 40) ?? new Date(0).toISOString(),
    lang: str(t.lang, 5) ?? "es",
    ...(str(t.country, 3) ? { country: str(t.country, 3)! } : {}),
    ...(str(t.pillar, 80) ? { pillar: str(t.pillar, 80)! } : {}),
    // `route` is DELIBERATELY NOT projected. It is retained on the internal ticket
    // record (GapTicket carries it, detectGap sets it, the store keeps it) but it
    // is a user-supplied field, and /api/backlog is unauthenticated + /vacios
    // renders it publicly — /vacios composes its row line from country + pillar
    // and never reads route, so dropping it from the published shape loses nothing
    // while ensuring no user-supplied text reaches the public surface.
    empty: strList(t.empty, 120, 24),
    candidate_sources: sources,
    ...(missing.length ? { missing_indicators: missing } : {}),
  };
}

/** Read the backlog for the public surface: distinct tickets, each with the
 *  number of times it has been raised, newest first. Returns the in-memory ring
 *  when the store is unconfigured, and [] when it is unreachable. */
export async function readGaps(
  limit = 200,
  env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {},
  fetchImpl: FetchLike = fetch,
): Promise<{ configured: boolean; gaps: Array<GapTicket & { hits: number }> }> {
  const e = readUpstashEnv(env);
  const cap = Math.min(Math.max(limit, 1), 500);
  if (!upstashConfigured(e)) {
    return {
      configured: false,
      // Sanitized on this path too, so the published shape has exactly ONE
      // definition regardless of which sink answered.
      gaps: memoryGaps()
        .slice(0, cap)
        .map((g) => sanitizeTicket(g))
        .filter((g): g is GapTicket => g !== null)
        .map((g) => ({ ...g, hits: memoryHits.get(g.id) ?? 1 })),
    };
  }
  try {
    const rows = await cmd(e, ["LRANGE", GAPS_KEY, -cap, -1], fetchImpl);
    if (!Array.isArray(rows)) return { configured: true, gaps: [] };
    const tickets: GapTicket[] = [];
    for (const row of rows) {
      if (typeof row !== "string") continue;
      try {
        const t = sanitizeTicket(JSON.parse(row));
        if (t) tickets.push(t);
      } catch {
        /* skip a corrupt row */
      }
    }
    tickets.reverse();
    let counts: Record<string, unknown> = {};
    try {
      const raw = await cmd(e, ["HGETALL", GAPS_COUNT_KEY], fetchImpl);
      // Upstash returns HGETALL as a flat [field, value, …] array.
      if (Array.isArray(raw)) {
        for (let i = 0; i + 1 < raw.length; i += 2) counts[String(raw[i])] = raw[i + 1];
      } else if (raw && typeof raw === "object") {
        counts = raw as Record<string, unknown>;
      }
    } catch {
      /* counts are an enrichment, not the record */
    }
    return {
      configured: true,
      gaps: tickets.map((t) => ({ ...t, hits: Number(counts[t.id] ?? 1) || 1 })),
    };
  } catch {
    return { configured: true, gaps: [] };
  }
}
