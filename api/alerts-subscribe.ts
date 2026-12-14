// Vercel function: self-serve alert subscription (SOW 5.1 follow-on).
//   GET  /api/alerts-subscribe → { configured } so the page knows if email is live
//   POST /api/alerts-subscribe → validate, email the subscriber a confirmation +
//                                notify the Futuros inbox, via Mailgun over fetch.
//
// Honest behavior when MAILGUN_* env is unset: it does NOT pretend to subscribe —
// it returns { ok:false, reason:"email_not_configured" } so the page falls back to
// a mailto link. There is no subscriptions store (see server/alerts/subscribe.ts);
// the weekly digest itself is a separate cron. Same runtime shape as api/chat.ts /
// api/alerts-digest.ts: Node runtime, Web-fetch named exports, .js imports.

import { makeJson } from "../server/http/json.js";
import { createHmac } from "node:crypto";
import {
  validateSubscription,
  readMailgunEnv,
  mailgunConfigured,
  buildMessages,
  sendMailgun,
  addressSendAllowed,
  canonicalEmail,
} from "../server/alerts/subscribe.js";
import { rateLimit } from "../server/http/rate-limit.js";
import { clientIp } from "../server/http/client-ip.js";
import { readJsonLimited, BodyTooLargeError } from "../server/http/body-limit.js";

export const config = { maxDuration: 30 };

const json = makeJson({ "Content-Type": "application/json", "Cache-Control": "no-store" });

// Salt for the per-address rate-limit KEY (below). Env-overridable so an operator can
// rotate it; the committed default is PUBLIC — the same trade-off TRUST_ID_SALT and
// hashIp already make, and acceptable here because this digest exists to keep raw
// addresses OUT OF THE STORE, not to make a known address unguessable. It must resolve
// to a DEFINED string: `createHmac` throws on an undefined key, so reading two optional
// env vars without a literal fallback would turn an unset salt into a 500 on every
// subscribe — the endpoint has to degrade to a public-salt digest instead.
const ADDRESS_KEY_SALT = "futuros-alerts-addr-key-v1";

/** Rate-limit key material for one recipient inbox: a keyed digest of the canonical
 *  address. The cap must partition per-recipient, but the raw address in the key name
 *  meant every subscriber's email sat in plaintext in the Upstash keyspace — a store
 *  shared by every endpoint, whose whole premise is that it holds no PII, and whose key
 *  names surface in any REST listing, console view or backup. An HMAC gives the
 *  identical partition with nothing recoverable from it. Truncated to 32 hex chars:
 *  128 bits, far beyond collision risk for a rate-limit bucket. */
function addressKey(email: string): string {
  const salt = process.env.RATE_LIMIT_KEY_SALT || process.env.TRUST_ID_SALT || ADDRESS_KEY_SALT;
  return createHmac("sha256", salt).update(canonicalEmail(email)).digest("hex").slice(0, 32);
}

export async function GET(): Promise<Response> {
  const env = readMailgunEnv(process.env as Record<string, string | undefined>);
  return json({ configured: mailgunConfigured(env) });
}

export async function POST(req: Request): Promise<Response> {
  // Anti email-bomb #1: per-IP rate limit (the confirmation email goes to a
  // client-supplied address, so an unbounded POST is a spam cannon).
  const rl = await rateLimit(`alerts-subscribe:${clientIp(req)}`, { max: 5, windowMs: 60_000 });
  if (rl.limited) return json({ ok: false, reason: "rate_limited", retry_after: rl.retryAfter }, 429);

  let body: unknown;
  try {
    body = await readJsonLimited(req);
  } catch (e) {
    if (e instanceof BodyTooLargeError) return json({ ok: false, error: "request body too large" }, 413);
    return json({ ok: false, error: "invalid JSON body" }, 400);
  }

  const v = validateSubscription(body);
  if (!v.ok) return json({ ok: false, error: v.error }, 400);

  const env = readMailgunEnv(process.env as Record<string, string | undefined>);
  if (!mailgunConfigured(env)) {
    // No transactional email configured — be explicit so the client can offer a
    // mailto fallback rather than silently dropping the subscription.
    return json({ ok: false, reason: "email_not_configured", message: "Automatic email isn't configured yet — use the email link to subscribe." }, 200);
  }

  // Anti email-bomb #2: per-ADDRESS cap so an attacker rotating IPs still can't flood
  // one victim inbox with confirmations. This MUST be cross-instance (Upstash-backed
  // when configured): IP rotation spreads requests across serverless instances, each
  // with fresh module state, so a per-instance Map is defeated by exactly the threat
  // it exists for. `rateLimit` degrades to memory only when no store is configured.
  // Keyed on a DIGEST of the CANONICAL address (see `addressKey`): the store never sees
  // a subscriber's email, and `victim+1@`, `victim+2@`, … can no longer walk past a cap
  // that is supposed to be per-inbox. Only the KEY is transformed — the address we
  // store, send to and echo back stays exactly what the user typed.
  const cap = await rateLimit(`alerts-subscribe-addr:${addressKey(v.sub.email)}`, { max: 3, windowMs: 3_600_000 });
  if (cap.limited) return json({ ok: false, reason: "rate_limited", retry_after: cap.retryAfter }, 429);

  // In-memory per-instance backstop behind the primary cross-instance gate (covers a
  // flaky store window without ever loosening the cap for legitimate users).
  // Canonicalized for the same reason as the primary gate — a backstop a `+tag` walks
  // past is no backstop. No digest needed here: this Map never leaves the instance and
  // is not a store of record.
  const local = addressSendAllowed(canonicalEmail(v.sub.email));
  if (!local.allowed) return json({ ok: false, reason: "rate_limited", retry_after: local.retryAfter }, 429);

  // Anti email-bomb #3: aggregate/global send ceiling — an attacker rotating IPs
  // with DISTINCT recipient addresses would otherwise drive unbounded Mailgun sends
  // (cost + domain reputation + operator-inbox flood). Sized well above legitimate
  // signup volume for a niche platform.
  const g = await rateLimit("alerts-subscribe:global", { max: 100, windowMs: 3_600_000 });
  if (g.limited) return json({ ok: false, reason: "rate_limited", retry_after: g.retryAfter }, 429);

  const { confirm, notify } = buildMessages(v.sub, env.notify);
  const results = await Promise.allSettled([
    sendMailgun(env, confirm, fetch as never),
    ...(notify ? [sendMailgun(env, notify, fetch as never)] : []),
  ]);

  const confirmOk = results[0].status === "fulfilled" && (results[0].value as { ok: boolean }).ok;
  if (!confirmOk) return json({ ok: false, reason: "send_failed", message: "We couldn't send the confirmation — try the email link." }, 502);
  return json({ ok: true, email: v.sub.email });
}
