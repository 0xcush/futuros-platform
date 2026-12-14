// POST /api/access-checkout → Stripe Checkout Session for a credit pack.
// GET  /api/access-checkout → { configured, packs } public pricing probe.

import { makeJson } from "../server/http/json.js";
import { CREDIT_PACKS, packById } from "../server/access/pricing.js";
import { createCheckoutSession, readStripeEnv, stripeConfigured } from "../server/access/stripe.js";
import { accessStoreConfigured } from "../server/access/keys.js";
import { accessEnabled } from "../server/access/auth.js";
import { selfOrigin } from "../server/http/self-origin.js";
import { rateLimit } from "../server/http/rate-limit.js";
import { clientIp } from "../server/http/client-ip.js";
import { readJsonLimited, BodyTooLargeError } from "../server/http/body-limit.js";

export const config = { maxDuration: 30 };

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/;

const json = makeJson({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });

export async function GET(): Promise<Response> {
  const stripe = readStripeEnv();
  return json({
    ok: true,
    service: "access-checkout",
    access_enabled: accessEnabled(),
    configured: stripeConfigured(stripe) && accessStoreConfigured(),
    stripe: stripeConfigured(stripe),
    store: accessStoreConfigured(),
    packs: CREDIT_PACKS.map((p) => ({
      id: p.id,
      amount_cents: p.amount_cents,
      currency: p.currency,
      credits: p.credits,
      label_es: p.label_es,
      label_en: p.label_en,
      label_pt: p.label_pt,
    })),
  });
}

export async function POST(req: Request): Promise<Response> {
  const rl = await rateLimit(`access-checkout:${clientIp(req)}`, { max: 10, windowMs: 60_000 });
  if (rl.limited) return json({ ok: false, error: "rate_limited", retry_after: rl.retryAfter }, 429);

  if (!accessStoreConfigured() || !stripeConfigured(readStripeEnv())) {
    return json(
      {
        ok: false,
        error: "not_configured",
        message: "Paid access is not configured on this deployment (Stripe + Upstash + ACCESS_KEY_PEPPER).",
      },
      503,
    );
  }

  let body: unknown;
  try {
    body = await readJsonLimited(req, 8_000);
  } catch (e) {
    if (e instanceof BodyTooLargeError) return json({ ok: false, error: "body_too_large" }, 413);
    return json({ ok: false, error: "invalid_json" }, 400);
  }
  const o = (body || {}) as Record<string, unknown>;
  const email = typeof o.email === "string" ? o.email.trim() : "";
  const packId = typeof o.pack === "string" ? o.pack : "";
  const lang = o.lang === "en" || o.lang === "pt" ? o.lang : "es";
  if (!EMAIL_RE.test(email)) return json({ ok: false, error: "invalid_email" }, 400);
  const pack = packById(packId);
  if (!pack) return json({ ok: false, error: "invalid_pack" }, 400);

  const origin = selfOrigin(req);
  const successUrl = `${origin}/acceso?session_id={CHECKOUT_SESSION_ID}`;
  const cancelUrl = `${origin}/acceso?cancelled=1`;

  const session = await createCheckoutSession({
    pack,
    email,
    successUrl,
    cancelUrl,
    lang,
  });
  if (!session.ok) return json({ ok: false, error: session.error }, 502);
  return json({ ok: true, id: session.id, url: session.url });
}
