// Vercel function: /api/consensus — the FROZEN anonymous consensus baseline.
//
// GET returns the read-only aggregate of anonymous answers recorded before
// 2026-10 (Upstash Redis, server/consensus/store.ts); it degrades to
// { configured:false } when no Redis env is set. POST used to accept anonymous
// answers; since accounts launched it answers 410 Gone: new answers are
// civic_action rows written by signed-in users through /api/civic, and the page
// merges both sources.
//
// Named GET/POST exports + .js import extensions match api/chat.ts (Vercel's
// Node runtime ignores a default-exported Response).

import { handleConsensus } from "../server/consensus/handler.js";
import { clientIp } from "../server/http/client-ip.js";
import { rateLimit } from "../server/http/rate-limit.js";

export const config = { maxDuration: 10 };

// GET is a read-only aggregate: brief shared-cache TTL spares Upstash an HVALS on
// every organic reader while staying near-live (SWR serves stale for 30s while a
// single origin refresh runs).
const GET_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "public, s-maxage=15, stale-while-revalidate=30",
};
const NO_STORE_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
};

export async function GET(req: Request): Promise<Response> {
  // Cache-busting query strings (`?n=<random>`) defeat the 15s CDN TTL and would
  // otherwise turn an unthrottled GET into an unbounded Upstash HVALS loop.
  const { limited, retryAfter } = await rateLimit(`consensus-read:${clientIp(req)}`, {
    max: 60,
    windowMs: 60_000,
  });
  if (limited) {
    return new Response(JSON.stringify({ error: "rate limit exceeded; retry shortly" }), {
      status: 429,
      headers: { ...NO_STORE_HEADERS, "Retry-After": String(retryAfter) },
    });
  }
  return new Response(JSON.stringify(await handleConsensus()), { status: 200, headers: GET_HEADERS });
}

export async function POST(): Promise<Response> {
  return new Response(
    JSON.stringify({
      error: "consensus_writes_moved",
      message: "Anonymous consensus answers are closed. Sign in and POST to /api/civic with kind=consensus.",
      use: "/api/civic",
    }),
    { status: 410, headers: NO_STORE_HEADERS },
  );
}
