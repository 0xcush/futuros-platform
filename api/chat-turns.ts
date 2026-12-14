// Vercel function: GET /api/chat-turns → the PRIVATE full-turn chat log.
//
// Same auth posture as api/questions.ts (fail-closed on QUESTION_LOG_TOKEN).
// Rows carry user questions AND assistant answers — never cache, never public.

import { safeEqual } from "../server/http/safe-equal.js";
import { makeJson } from "../server/http/json.js";
import { readTurns } from "../server/backlog/turns.js";
import { rateLimit } from "../server/http/rate-limit.js";
import { clientIp } from "../server/http/client-ip.js";
import { conversationStoreFromEnv } from "../server/chat/persist-db.js";
import { turnLogEntriesFromStore } from "../server/chat/persist.js";

export const config = { maxDuration: 15 };

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 500;

const json = makeJson({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });

export async function GET(req: Request): Promise<Response> {
  const rl = await rateLimit(`chat-turns:${clientIp(req)}`, { max: 30, windowMs: 60_000 });
  if (rl.limited) return json({ ok: false, error: "rate_limited" }, 429, { "Retry-After": String(rl.retryAfter) });

  const expected = process.env.QUESTION_LOG_TOKEN;
  if (!expected) return json({ ok: false, error: "not_configured" }, 503);

  const presented = req.headers.get("authorization") ?? "";
  const bearer = presented.startsWith("Bearer ") ? presented.slice(7) : "";
  if (!bearer || !safeEqual(bearer, expected)) return json({ ok: false, error: "unauthorized" }, 401);

  const url = new URL(req.url);
  const limit = Math.min(Math.max(Number(url.searchParams.get("limit")) || DEFAULT_LIMIT, 1), MAX_LIMIT);
  const country = (url.searchParams.get("country") ?? "").toUpperCase();
  const pillar = url.searchParams.get("pillar") ?? "";
  const status = url.searchParams.get("status") ?? "";

  // Postgres first (hashed user ids), Redis/memory otherwise.
  const store = await conversationStoreFromEnv();
  if (store) {
    const rows = await turnLogEntriesFromStore(store, limit);
    const filtered = rows.filter(
      (t) => (!country || t.country === country) && (!pillar || t.pillar === pillar) && (!status || t.status === status),
    );
    return json({ ok: true, configured: true, source: "postgres", count: filtered.length, turns: filtered });
  }

  const { configured, turns } = await readTurns(limit);
  const filtered = turns.filter(
    (t) =>
      (!country || t.country === country) &&
      (!pillar || t.pillar === pillar) &&
      (!status || t.status === status),
  );

  return json({
    ok: true,
    configured,
    source: "redis",
    count: filtered.length,
    turns: filtered,
  });
}
