// Vercel cron function: a scheduled corpus "what changed" digest (SOW 5.1, MVP).
//   GET  /api/alerts-digest → preview the current digest (public corpus data),
//                              OR — carrying the cron credential — the dispatch below,
//                              because vercel.json schedules this route as a GET.
//   POST /api/alerts-digest → (cron-only) build the digest + POST it as JSON to
//                              each webhook URL in the ALERTS_WEBHOOKS env var.
//                              No-op until that env is set, so shipping is safe.
//
// Scope: a GLOBAL anomaly digest to webhook subscribers. Per-user watch filtering,
// a self-serve subscribe UI, and email delivery (Mailgun, in the parent daemon)
// are the documented follow-on — see server/alerts/README.md. Same runtime shape
// as api/chat.ts / api/mcp.ts: Node runtime, named Web-fetch exports, .js imports.

import { safeEqual } from "../server/http/safe-equal.js";
import { makeJson } from "../server/http/json.js";
import { FetchDataSource } from "../server/chat/data.js";
import { buildDigest, type DigestLang } from "../server/alerts/digest.js";
import { selfOrigin } from "../server/http/self-origin.js";
import { rateLimit } from "../server/http/rate-limit.js";
import { clientIp } from "../server/http/client-ip.js";

export const config = { maxDuration: 60 };

const json = makeJson({ "Content-Type": "application/json" });

/** Does this request carry the platform's cron credential? Vercel sends
 *  `Authorization: Bearer $CRON_SECRET` on scheduled invocations when CRON_SECRET is
 *  set. Returns false when the secret is UNSET, so the webhook fan-out can never be
 *  triggered without a configured secret, and compares constant-time — a plain `!==`
 *  short-circuits at the first differing byte, leaking secret bytes via timing. */
function cronAuthorized(req: Request): boolean {
  const cronSecret = process.env.CRON_SECRET;
  const auth = req.headers.get("authorization") ?? "";
  return !!cronSecret && safeEqual(auth, `Bearer ${cronSecret}`);
}

/** Build the digest and fan it out to every ALERTS_WEBHOOKS URL. Callers MUST have
 *  established cron auth first — this is the side-effecting path. */
async function dispatch(req: Request): Promise<Response> {
  // Fetch the corpus from THIS deployment's trusted origin (platform-set), never a
  // client-supplied Host header — removes the SSRF-shaped fan-out target.
  const data = new FetchDataSource(selfOrigin(req));
  const items = await buildDigest(data, 12);
  const webhooks = (process.env.ALERTS_WEBHOOKS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const payload = { source: "futuros-alerts", generated_at: new Date().toISOString(), count: items.length, items };

  const results = await Promise.allSettled(
    webhooks.map((url) =>
      fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) }),
    ),
  );
  const delivered = results.filter((r) => r.status === "fulfilled").length;
  // no-store on the side-effecting path: this response must never be served from a
  // cache, or a cached 200 would report a fan-out that this invocation never performed
  // — the failure mode is a digest that looks delivered while no webhook was called.
  return json({ dispatched: webhooks.length, delivered, items: items.length }, 200, { "Cache-Control": "no-store" });
}

export async function GET(req: Request): Promise<Response> {
  // The Vercel cron entry (vercel.json) invokes this route as a GET, but the fan-out
  // lived only on POST — so the scheduled job rendered the public preview and the
  // digest never reached a single webhook. An AUTHENTICATED GET therefore dispatches,
  // exactly as POST does; anything without the cron credential falls through to the
  // unchanged public preview. Checked BEFORE the per-IP limiter so a busy preview
  // minute (30/min, shared with whatever IP the platform's cron presents) can never
  // silently eat the weekly run.
  if (cronAuthorized(req)) return dispatch(req);

  // The preview builds a digest (corpus reads) on every hit — bound it per IP so an
  // unauthenticated loop can't turn it into a free compute/amplification endpoint.
  const ip = clientIp(req);
  const rl = await rateLimit(`alerts-digest:${ip}`, { max: 30, windowMs: 60_000 });
  if (rl.limited) return json({ error: "rate_limited" }, 429);

  const data = new FetchDataSource(selfOrigin(req));
  // /alertas tells EN and PT readers this endpoint is the part that works today, then handed
  // them Spanish labels with no way to ask otherwise. ?lang= fixes that; ES stays the default.
  const q = new URL(req.url).searchParams.get("lang");
  const lang: DigestLang = q === "en" || q === "pt" ? q : "es";
  const items = await buildDigest(data, 12, new Date().getFullYear(), lang);
  // Public aggregate corpus data → let the CDN absorb repeat hits.
  return json({ source: "futuros-alerts", lang, count: items.length, items }, 200, {
    "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600",
  });
}

export async function POST(req: Request): Promise<Response> {
  // Cron auth: require an exact `Authorization: Bearer $CRON_SECRET`, and REJECT when
  // CRON_SECRET is unset. (The old presence-only `x-vercel-cron-signature != null`
  // branch was spoofable by any curl and is removed.) See `cronAuthorized`.
  if (!cronAuthorized(req)) return json({ error: "unauthorized" }, 401);
  return dispatch(req);
}
