// Vercel function: GET /api/questions → the PRIVATE question log.
//
// The mirror image of api/backlog.ts. That endpoint is unauthenticated because
// a gap ticket carries only platform vocabulary; this one is token-gated because
// its rows carry the user's actual words.
//
// Auth posture is the api/alerts-digest.ts one, and it is FAIL-CLOSED: the
// request must present `Authorization: Bearer $QUESTION_LOG_TOKEN`, and when
// QUESTION_LOG_TOKEN is unset the endpoint refuses every request rather than
// falling open. A deployment that forgets to set the token therefore serves
// nothing, instead of publishing the log to the internet — the failure mode we
// can afford is "the operator cannot read it", never "everyone can".
//
// Runtime shape matches every other function here: Node runtime, named Web-fetch
// export, `.js` import extensions (native ESM under "type":"module").

import { safeEqual } from "../server/http/safe-equal.js";
import { makeJson } from "../server/http/json.js";
import { readQuestions } from "../server/backlog/questions.js";
import { rateLimit } from "../server/http/rate-limit.js";
import { clientIp } from "../server/http/client-ip.js";
import { conversationStoreFromEnv } from "../server/chat/persist-db.js";
import { questionLogEntriesFromStore } from "../server/chat/persist.js";

export const config = { maxDuration: 15 };

const DEFAULT_LIMIT = 100;
const MAX_LIMIT = 1_000;

const json = makeJson({
  "Content-Type": "application/json; charset=utf-8",
  // Never cached anywhere: this body is private by definition, so a shared
  // CDN cache would be a disclosure bug.
  "Cache-Control": "no-store",
});

export async function GET(req: Request): Promise<Response> {
  // Rate-limit before the auth compare so a token-guessing loop is bounded too.
  const rl = await rateLimit(`questions:${clientIp(req)}`, { max: 30, windowMs: 60_000 });
  if (rl.limited) return json({ ok: false, error: "rate_limited" }, 429, { "Retry-After": String(rl.retryAfter) });

  const expected = process.env.QUESTION_LOG_TOKEN;
  // Fail closed. No token configured → the private log is unreadable, full stop.
  if (!expected) return json({ ok: false, error: "not_configured" }, 503);

  const presented = req.headers.get("authorization") ?? "";
  const bearer = presented.startsWith("Bearer ") ? presented.slice(7) : "";
  if (!bearer || !safeEqual(bearer, expected)) return json({ ok: false, error: "unauthorized" }, 401);

  const url = new URL(req.url);
  const limit = Math.min(Math.max(Number(url.searchParams.get("limit")) || DEFAULT_LIMIT, 1), MAX_LIMIT);
  const country = (url.searchParams.get("country") ?? "").toUpperCase();
  const pillar = url.searchParams.get("pillar") ?? "";

  // Account history: once message rows exist, the Redis question log
  // stops being written for signed-in turns, so the private read comes from
  // Postgres first (user ids hashed, never raw) and falls back to Redis for
  // deployments without DATABASE_URL and for unpersisted turns.
  const store = await conversationStoreFromEnv();
  if (store) {
    const rows = await questionLogEntriesFromStore(store, limit);
    const filtered = rows.filter((q) => (!country || q.country === country) && (!pillar || q.pillar === pillar));
    return json({ ok: true, configured: true, source: "postgres", count: filtered.length, questions: filtered });
  }

  const { configured, questions } = await readQuestions(limit);
  const filtered = questions.filter(
    (q) => (!country || q.country === country) && (!pillar || q.pillar === pillar),
  );

  return json({
    ok: true,
    /** false → no durable store on this deployment; `questions` is this
     *  instance's in-memory ring and is neither shared nor persistent. */
    configured,
    source: "redis",
    count: filtered.length,
    questions: filtered,
  });
}
