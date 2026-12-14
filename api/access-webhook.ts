// POST /api/access-webhook — Stripe → mint/top-up API key, email plaintext once.
// Raw body required for signature verification (do not JSON-parse first).

import { makeJson } from "../server/http/json.js";
import { creditOrMint, accessStoreConfigured } from "../server/access/keys.js";
import {
  parseCheckoutCompleted,
  readStripeEnv,
  stripeWebhookConfigured,
  verifyStripeSignature,
} from "../server/access/stripe.js";
import { readMailgunEnv, mailgunConfigured, sendMailgun } from "../server/alerts/subscribe.js";

export const config = { maxDuration: 30 };

const json = makeJson({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });

export async function POST(req: Request): Promise<Response> {
  const stripe = readStripeEnv();
  if (!stripeWebhookConfigured(stripe) || !accessStoreConfigured()) {
    return json({ ok: false, error: "not_configured" }, 503);
  }

  const raw = await req.text();
  if (raw.length > 256_000) return json({ ok: false, error: "body_too_large" }, 413);
  const sig = req.headers.get("stripe-signature");
  if (!verifyStripeSignature(raw, sig, stripe.webhookSecret!)) {
    return json({ ok: false, error: "invalid_signature" }, 400);
  }

  let event: unknown;
  try {
    event = JSON.parse(raw);
  } catch {
    return json({ ok: false, error: "invalid_json" }, 400);
  }

  const paid = parseCheckoutCompleted(event);
  if (!paid) {
    // Acknowledge unrelated events so Stripe does not retry forever.
    return json({ ok: true, ignored: true });
  }

  let result: Awaited<ReturnType<typeof creditOrMint>>;
  try {
    result = await creditOrMint({
      email: paid.email,
      credits: paid.credits,
      pack: paid.pack,
      sessionId: paid.id,
    });
  } catch (e) {
    console.error("[access-webhook] creditOrMint failed", e);
    return json({ ok: false, error: "store_failed" }, 500);
  }

  // Email the plaintext key only when freshly minted. Top-ups keep the existing key.
  if (result.minted && result.plaintext) {
    const mailEnv = readMailgunEnv(process.env as Record<string, string | undefined>);
    if (mailgunConfigured(mailEnv)) {
      const body = [
        "Tu clave de API de Futuros (guárdala — no se vuelve a mostrar completa):",
        "",
        result.plaintext,
        "",
        `Créditos: ${result.credits}`,
        "",
        "Úsala así:",
        "  Authorization: Bearer " + result.plaintext,
        "  (MCP también acepta X-Api-Key)",
        "",
        "Documentación: https://futuros.xyz/acceso",
        "MCP: https://futuros.xyz/api/mcp",
        "Chat API: https://futuros.xyz/api/chat",
        "",
        "La API de datos abiertos estáticos (/api/v1) sigue siendo gratuita y sin clave.",
      ].join("\n");
      const sent = await sendMailgun(
        mailEnv,
        {
          to: paid.email,
          subject: "Futuros — tu clave de API",
          text: body,
        },
        fetch as never,
      );
      if (!sent.ok) console.warn("[access-webhook] mailgun send failed", sent.status);
    } else {
      console.warn("[access-webhook] key minted but MAILGUN_* unset — key only in Stripe/session success path");
    }
  }

  return json({
    ok: true,
    key_id: result.key_id,
    credits: result.credits,
    minted: result.minted,
    // Never echo plaintext in the webhook response (Stripe dashboard logs).
  });
}
