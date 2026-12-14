/**
 * Stripe Checkout for prepaid credit packs — raw HTTPS, no SDK (matches Mailgun /
 * Upstash style in this repo).
 *
 * Flow: POST /api/access-checkout → Checkout Session → customer pays →
 * Stripe POSTs /api/access-webhook → we mint/top-up a key and email it.
 */

import { createHmac, timingSafeEqual } from "node:crypto";
import { packById, type CreditPack, type CreditPackId } from "./pricing.js";

export interface StripeEnv {
  secretKey?: string;
  webhookSecret?: string;
}

export function readStripeEnv(env: Record<string, string | undefined> = process.env): StripeEnv {
  return {
    secretKey: env.STRIPE_SECRET_KEY?.trim(),
    webhookSecret: env.STRIPE_WEBHOOK_SECRET?.trim(),
  };
}

export function stripeConfigured(e: StripeEnv): boolean {
  return Boolean(e.secretKey);
}

export function stripeWebhookConfigured(e: StripeEnv): boolean {
  return Boolean(e.secretKey && e.webhookSecret);
}

type FetchLike = (
  url: string,
  init: { method: string; headers: Record<string, string>; body?: string },
) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown>; text: () => Promise<string> }>;

function formBody(params: Record<string, string>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) sp.set(k, v);
  return sp.toString();
}

export async function createCheckoutSession(
  opts: {
    pack: CreditPack;
    email: string;
    successUrl: string;
    cancelUrl: string;
    env?: StripeEnv;
    fetchImpl?: FetchLike;
    lang?: "es" | "en" | "pt";
  },
): Promise<{ ok: true; id: string; url: string } | { ok: false; error: string }> {
  const env = opts.env ?? readStripeEnv();
  if (!stripeConfigured(env)) return { ok: false, error: "stripe_not_configured" };

  const label =
    opts.lang === "en" ? opts.pack.label_en : opts.lang === "pt" ? opts.pack.label_pt : opts.pack.label_es;

  const body = formBody({
    mode: "payment",
    "customer_email": opts.email.trim().toLowerCase(),
    success_url: opts.successUrl,
    cancel_url: opts.cancelUrl,
    client_reference_id: opts.pack.id,
    "metadata[pack]": opts.pack.id,
    "metadata[credits]": String(opts.pack.credits),
    "metadata[email]": opts.email.trim().toLowerCase(),
    "line_items[0][quantity]": "1",
    "line_items[0][price_data][currency]": opts.pack.currency,
    "line_items[0][price_data][unit_amount]": String(opts.pack.amount_cents),
    "line_items[0][price_data][product_data][name]": `Futuros API · ${label}`,
    "line_items[0][price_data][product_data][description]":
      `${opts.pack.credits} prepaid credits for Futuros Chat API + MCP (futuros.xyz/acceso)`,
  });

  const fetchImpl = opts.fetchImpl ?? (fetch as unknown as FetchLike);
  const res = await fetchImpl("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.secretKey}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body,
  });
  const data = (await res.json()) as { id?: string; url?: string; error?: { message?: string } };
  if (!res.ok || !data.id || !data.url) {
    return { ok: false, error: data.error?.message || `stripe_${res.status}` };
  }
  return { ok: true, id: data.id, url: data.url };
}

/** Verify Stripe-Signature header (v1 scheme). */
export function verifyStripeSignature(
  rawBody: string,
  signatureHeader: string | null,
  secret: string,
  toleranceSec = 300,
): boolean {
  if (!signatureHeader || !secret) return false;
  const parts = Object.fromEntries(
    signatureHeader.split(",").map((p) => {
      const [k, ...rest] = p.split("=");
      return [k.trim(), rest.join("=")];
    }),
  ) as Record<string, string>;
  const ts = parts.t;
  const v1 = parts.v1;
  if (!ts || !v1) return false;
  const age = Math.abs(Math.floor(Date.now() / 1000) - Number(ts));
  if (!Number.isFinite(age) || age > toleranceSec) return false;
  const expected = createHmac("sha256", secret).update(`${ts}.${rawBody}`).digest("hex");
  try {
    const a = Buffer.from(expected, "utf8");
    const b = Buffer.from(v1, "utf8");
    if (a.length !== b.length) return false;
    return timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export interface PaidCheckoutSession {
  id: string;
  email: string;
  pack: CreditPackId;
  credits: number;
}

export function parseCheckoutCompleted(event: unknown): PaidCheckoutSession | null {
  if (!event || typeof event !== "object") return null;
  const ev = event as { type?: string; data?: { object?: Record<string, unknown> } };
  if (ev.type !== "checkout.session.completed") return null;
  const obj = ev.data?.object;
  if (!obj || obj.payment_status === "unpaid") return null;
  const meta = (obj.metadata || {}) as Record<string, string>;
  const email =
    (typeof obj.customer_email === "string" && obj.customer_email) ||
    meta.email ||
    (typeof (obj.customer_details as { email?: string } | undefined)?.email === "string"
      ? (obj.customer_details as { email: string }).email
      : "");
  const packId = meta.pack || (typeof obj.client_reference_id === "string" ? obj.client_reference_id : "");
  const pack = packById(packId);
  if (!email || !pack) return null;
  const credits = Number(meta.credits) || pack.credits;
  return { id: String(obj.id), email: email.trim().toLowerCase(), pack: pack.id, credits };
}
