// Vercel function: GET /api/backlog → the public data-gap backlog (ACT-12).
//
// Every time the chat is asked something the corpus cannot answer, the handler
// files a structured ticket (server/backlog/gaps.ts) instead of letting the
// signal die with the request. This endpoint is how that backlog becomes
// visible: to the SPA (the /vacios surface), to the ingestion lane deciding what
// to source next, and to anyone who wants to check that "no tenemos ese dato"
// is followed by something.
//
// Read-only on purpose. Tickets are written server-side by the chat handler, in
// the same process that observed the empty retrieval; there is no browser-facing
// write path to abuse. Honest when unconfigured (the api/intake.ts pattern):
// with no Upstash env we return the instance's in-memory ring and
// `configured:false`, never a pretence that a shared backlog exists.
//
// Runtime shape matches every other function here: Node runtime, named Web-fetch
// export, `.js` import extensions (native ESM under "type":"module").

import { makeJson } from "../server/http/json.js";
import { readGaps } from "../server/backlog/gaps.js";
import { rateLimit } from "../server/http/rate-limit.js";
import { clientIp } from "../server/http/client-ip.js";

export const config = { maxDuration: 15 };

const DEFAULT_LIMIT = 100;
const MAX_LIMIT = 500;

const json = makeJson({
  "Content-Type": "application/json; charset=utf-8",
  // Short shared cache: the backlog is append-mostly and a stale minute is
  // harmless, but it must never be pinned by a CDN for hours.
  "Cache-Control": "public, max-age=0, s-maxage=60, stale-while-revalidate=300",
});

export async function GET(req: Request): Promise<Response> {
  const rl = await rateLimit(`backlog:${clientIp(req)}`, { max: 60, windowMs: 60_000 });
  if (rl.limited) return json({ ok: false, error: "rate_limited" }, 429, { "Retry-After": String(rl.retryAfter) });

  const url = new URL(req.url);
  const limit = Math.min(Math.max(Number(url.searchParams.get("limit")) || DEFAULT_LIMIT, 1), MAX_LIMIT);
  const country = (url.searchParams.get("country") ?? "").toUpperCase();
  const pillar = url.searchParams.get("pillar") ?? "";

  const { configured, gaps } = await readGaps(limit);
  const filtered = gaps.filter(
    (g) => (!country || g.country === country) && (!pillar || g.pillar === pillar),
  );

  return json({
    ok: true,
    /** false → the durable store is not wired on this deployment; `gaps` is this
     *  instance's in-memory ring and is neither shared nor persistent. */
    configured,
    count: filtered.length,
    gaps: filtered,
  });
}
