// HTTP handlers for the private deck. api/deck-access.ts and api/deck-slide.ts
// are thin Vercel exports; the vite dev plugin calls the same functions.

import { makeJson } from "../http/json.js";
import { rateLimit } from "../http/rate-limit.js";
import { clientIp } from "../http/client-ip.js";
import { readJsonLimited, BodyTooLargeError } from "../http/body-limit.js";
import { appendDeckLead, readDeckLeads } from "./store.js";
import { captureDeckSubmit, notifyDeckLead } from "./notify.js";
import { normalizeDeckLang, readSlide, slidesOnDisk } from "./slides.js";
import {
  DECK_COOKIE,
  DECK_SLIDE_COUNT,
  adminSecret,
  bearerMatches,
  clipMeta,
  parseDeckIdentity,
  readCookie,
  sessionCookie,
  signSession,
  signingSecret,
  verifySession,
  type DeckLead,
} from "./session.js";

const json = makeJson({
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
  "X-Robots-Tag": "noindex, nofollow",
});

function secureRequest(req: Request): boolean {
  const proto = req.headers.get("x-forwarded-proto") ?? new URL(req.url).protocol.replace(":", "");
  return proto === "https";
}

type FetchLike = typeof fetch;

export async function handleDeckAccess(
  req: Request,
  env: Record<string, string | undefined> = process.env,
  fetchImpl: FetchLike = fetch,
): Promise<Response> {
  if (req.method === "GET") return handleDeckStatus(req, env, fetchImpl);
  if (req.method === "POST") return handleDeckSubmit(req, env, fetchImpl);
  return json({ ok: false, error: "method not allowed" }, 405);
}

async function handleDeckStatus(
  req: Request,
  env: Record<string, string | undefined>,
  fetchImpl: FetchLike,
): Promise<Response> {
  if (bearerMatches(req.headers.get("authorization"), adminSecret(env))) {
    const rl = await rateLimit(`deck-admin:${clientIp(req)}`, { max: 30, windowMs: 60_000 });
    if (rl.limited) return json({ ok: false, error: "rate_limited" }, 429);
    const listed = await readDeckLeads(env, fetchImpl as never, 200);
    return json({ ok: listed.ok, leads: listed.leads, error: listed.error });
  }
  const secret = signingSecret(env);
  const token = readCookie(req.headers.get("cookie"), DECK_COOKIE);
  const unlocked = !!secret && verifySession(token, secret);
  const lang = new URL(req.url).searchParams.get("lang");
  return json({
    unlocked,
    slides: unlocked ? Math.min(slidesOnDisk(lang), DECK_SLIDE_COUNT) : 0,
    languages: ["en", "es"],
  });
}

async function handleDeckSubmit(
  req: Request,
  env: Record<string, string | undefined>,
  fetchImpl: FetchLike,
): Promise<Response> {
  const rl = await rateLimit(`deck-access:${clientIp(req)}`, { max: 8, windowMs: 60_000 });
  if (rl.limited) return json({ ok: false, error: "rate_limited", retry_after: rl.retryAfter }, 429);

  let body: unknown;
  try {
    body = await readJsonLimited(req, 8_000);
  } catch (e) {
    if (e instanceof BodyTooLargeError) return json({ ok: false, error: "request body too large" }, 413);
    return json({ ok: false, error: "invalid JSON body" }, 400);
  }

  const parsed = parseDeckIdentity(body);
  if (!parsed.ok) return json({ ok: false, error: parsed.error }, 400);

  const secret = signingSecret(env);
  if (!secret) return json({ ok: false, error: "server_misconfigured" }, 503);

  const referrerFromBody =
    body && typeof body === "object" ? clipMeta((body as { referrer?: unknown }).referrer as string | undefined) : undefined;
  const rawLang = body && typeof body === "object" ? (body as { lang?: unknown }).lang : undefined;
  const lang = rawLang === "en" || rawLang === "es" ? rawLang : undefined;
  const lead: DeckLead = {
    email: parsed.identity.email,
    ...(parsed.identity.name ? { name: parsed.identity.name } : {}),
    ...(parsed.identity.company ? { company: parsed.identity.company } : {}),
    at: new Date().toISOString(),
    user_agent: clipMeta(req.headers.get("user-agent")),
    referrer: referrerFromBody ?? clipMeta(req.headers.get("referer")),
    ...(lang ? { lang } : {}),
  };

  const stored = await appendDeckLead(env, lead, fetchImpl as never);
  const [notified] = await Promise.all([
    notifyDeckLead(env, lead, fetchImpl),
    captureDeckSubmit(lead, fetchImpl, env),
  ]);

  const token = signSession(secret);
  return json(
    { ok: true, persisted: stored.ok, notified },
    200,
    { "Set-Cookie": sessionCookie(token, secureRequest(req)) },
  );
}

export async function handleDeckSlide(req: Request, env: Record<string, string | undefined> = process.env): Promise<Response> {
  if (req.method !== "GET" && req.method !== "HEAD") {
    return json({ ok: false, error: "method not allowed" }, 405);
  }
  const secret = signingSecret(env);
  const token = readCookie(req.headers.get("cookie"), DECK_COOKIE);
  if (!secret || !verifySession(token, secret)) {
    return json({ ok: false, error: "locked" }, 401);
  }
  const url = new URL(req.url);
  const n = Number(url.searchParams.get("n"));
  const lang = normalizeDeckLang(url.searchParams.get("lang"));
  // private, no-store plus the lang in the filename: any cache that does key
  // on the response must still differ by the full URL, including ?lang=.
  const bytes = readSlide(n, lang);
  if (!bytes) return json({ ok: false, error: "not found" }, 404);
  const headers: Record<string, string> = {
    "Content-Type": "image/webp",
    "Cache-Control": "private, no-store",
    "X-Robots-Tag": "noindex, nofollow",
    "X-Content-Type-Options": "nosniff",
    "Content-Disposition": `inline; filename="slide-${String(n).padStart(2, "0")}-${lang}.webp"`,
  };
  if (req.method === "HEAD") return new Response(null, { status: 200, headers });
  return new Response(new Uint8Array(bytes), { status: 200, headers });
}
