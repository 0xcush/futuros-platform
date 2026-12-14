// Self-serve alert subscription core (SOW 5.1 follow-on) — pure + unit-tested.
// The Vercel function (api/alerts-subscribe.ts) is a thin transport over these:
// validate the untrusted body, build the localized emails, and send via Mailgun
// over fetch (the parent daemon's transactional-email path, no new SaaS).
//
// Honest scope: there is NO subscriptions store in this static-SPA + Vercel-cron
// architecture (a function can't write the parent repo's state/, and we add no
// Upstash). So a subscribe does two real things — emails the visitor a
// confirmation, and notifies the Futuros inbox so a human adds them to the next
// weekly digest (the weekly digest cron → ALERTS_WEBHOOKS). Per-user topic filtering and
// a durable store are the documented follow-on. We never pretend a watch is
// persisted when it isn't.

export type AlertLang = "es" | "en" | "pt";

export interface ValidSubscription {
  email: string;
  country: string | null; // ISO3 or null = all countries
  parameter: string | null; // pillar slug or null = all pillars
  lang: AlertLang;
}

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/;
const ISO_RE = /^[A-Z]{3}$/;
const SLUG_RE = /^[a-z0-9-]{2,40}$/;

/** Validate + normalize the untrusted request body. Never throws. */
export function validateSubscription(body: unknown): { ok: true; sub: ValidSubscription } | { ok: false; error: string } {
  if (!body || typeof body !== "object") return { ok: false, error: "missing body" };
  const b = body as Record<string, unknown>;
  const email = typeof b.email === "string" ? b.email.trim().toLowerCase() : "";
  if (!EMAIL_RE.test(email) || email.length > 254) return { ok: false, error: "a valid email is required" };

  const countryRaw = typeof b.country === "string" ? b.country.trim().toUpperCase() : "";
  const country = countryRaw && ISO_RE.test(countryRaw) ? countryRaw : null;
  const parameterRaw = typeof b.parameter === "string" ? b.parameter.trim() : "";
  const parameter = parameterRaw && SLUG_RE.test(parameterRaw) ? parameterRaw : null;
  const lang: AlertLang = b.lang === "en" || b.lang === "pt" ? b.lang : "es";

  return { ok: true, sub: { email, country, parameter, lang } };
}

/** The address a per-recipient abuse cap must be keyed on.
 *
 *  Sub-addressing is a bypass, not a nicety: `victim+1@x.io`, `victim+2@x.io`, … all
 *  land in the SAME inbox, so a cap keyed on the raw address is defeated by an
 *  attacker who just increments a tag — the per-address gate would count every
 *  request as a first one while the victim's inbox fills with our confirmations.
 *  Folding the `+tag` off the local part is what makes the cap actually per-inbox.
 *
 *  Deliberately does NOT fold dots. Dot-insensitivity (`a.b@` ≡ `ab@`) is a
 *  Google-operated-domain convention, not an email rule; applying it everywhere would
 *  merge genuinely distinct mailboxes and let one person's traffic lock another out.
 *  A leading `+` is likewise left alone — there is no tag to strip, and truncating to
 *  an empty local part would fold unrelated mailboxes onto one key.
 *
 *  KEYING ONLY. The address we store, email, and echo back is always exactly what the
 *  user typed — canonicalization here must never leak into delivery.
 */
export function canonicalEmail(email: string): string {
  const raw = email.trim().toLowerCase();
  const at = raw.lastIndexOf("@");
  if (at <= 0) return raw;
  const local = raw.slice(0, at);
  const domain = raw.slice(at + 1);
  const plus = local.indexOf("+");
  return `${plus > 0 ? local.slice(0, plus) : local}@${domain}`;
}

// ---- Per-address send cap (anti email-bomb, in-memory BACKSTOP) --------------------
// The confirmation email goes to an address the CLIENT supplies, so without a cap an
// attacker can script this endpoint to flood a victim inbox with our confirmations.
// This bounds how many confirmations a single address can trigger per window on THIS
// instance. It is NOT the primary gate: an IP-rotating attacker spreads requests
// across serverless instances, each with fresh module state, so a per-instance Map
// alone is defeated by its own threat model. The primary per-address gate lives in
// api/alerts-subscribe.ts via the cross-instance `rateLimit()` helper; this Map is a
// defense-in-depth backstop for the degraded (store-down / unconfigured) path.
// A bounded, self-sweeping Map. Never throws.
const ADDRESS_MAX_ENTRIES = 20_000;
const DEFAULT_ADDRESS_MAX = 3; // confirmations per address…
const DEFAULT_ADDRESS_WINDOW_MS = 60 * 60 * 1000; // …per hour
const addrHits = new Map<string, { count: number; resetAt: number }>();

/** Whether another confirmation may be sent to `email` right now. Bounded + self-sweeping. */
export function addressSendAllowed(
  email: string,
  now: number = Date.now(),
  max: number = DEFAULT_ADDRESS_MAX,
  windowMs: number = DEFAULT_ADDRESS_WINDOW_MS,
): { allowed: boolean; retryAfter: number } {
  const key = email.trim().toLowerCase();
  // Opportunistic cap: if the Map is full, drop expired entries, then the oldest.
  if (addrHits.size >= ADDRESS_MAX_ENTRIES) {
    for (const [k, v] of addrHits) {
      if (addrHits.size < ADDRESS_MAX_ENTRIES) break;
      if (now > v.resetAt) addrHits.delete(k);
    }
    while (addrHits.size >= ADDRESS_MAX_ENTRIES) {
      const oldest = addrHits.keys().next().value;
      if (oldest === undefined) break;
      addrHits.delete(oldest);
    }
  }
  const b = addrHits.get(key);
  if (!b || now > b.resetAt) {
    addrHits.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfter: 0 };
  }
  b.count += 1;
  if (b.count > max) return { allowed: false, retryAfter: Math.max(1, Math.ceil((b.resetAt - now) / 1000)) };
  return { allowed: true, retryAfter: 0 };
}

/** Test/ops hook: clear the per-address counters. */
export function resetAddressLimiter(): void {
  addrHits.clear();
}

export interface MailgunEnv { apiKey?: string; domain?: string; from?: string; notify?: string }

/** Read the Mailgun config from a process-env-like object. */
export function readMailgunEnv(env: Record<string, string | undefined>): MailgunEnv {
  return {
    apiKey: env.MAILGUN_API_KEY,
    domain: env.MAILGUN_DOMAIN,
    from: env.MAILGUN_FROM,
    notify: env.MAILGUN_NOTIFY || env.ALERTS_NOTIFY_EMAIL,
  };
}

export function mailgunConfigured(e: MailgunEnv): boolean {
  return !!(e.apiKey && e.domain && e.from);
}

export interface MailMessage { to: string; subject: string; text: string }

function scopeLabel(sub: ValidSubscription): string {
  const parts = [sub.parameter ?? null, sub.country ?? null].filter(Boolean);
  return parts.length ? parts.join(" · ") : { es: "toda la región", en: "the whole region", pt: "toda a região" }[sub.lang];
}

/** Build the localized confirmation (to the subscriber) + an internal notify
 *  (to the Futuros inbox). The confirmation does NOT promise per-topic filtering
 *  — it states honestly that the weekly digest is regional today. */
export function buildMessages(sub: ValidSubscription, notifyTo?: string): { confirm: MailMessage; notify?: MailMessage } {
  const scope = scopeLabel(sub);
  const confirm: MailMessage = {
    to: sub.email,
    subject: {
      es: "Estás suscrito a las alertas de Futuros",
      en: "You're subscribed to Futuros alerts",
      pt: "Você está inscrito nos alertas da Futuros",
    }[sub.lang],
    text: {
      es: `Gracias por suscribirte a las alertas de datos de Futuros.\n\nInterés: ${scope}.\n\nEl envío automático semanal por correo está en preparación: quedaste en la lista y te escribimos con el primer número. Mientras tanto puedes consultar el resumen de "qué cambió" (los mayores movimientos recientes, cada uno citado) en futuros.xyz/api/alerts-digest. El filtrado por tema/país está en camino; por ahora el resumen es regional.\n\nCada cifra de Futuros resuelve a una fuente citada. Puedes ver la salud de datos completa en futuros.xyz/confianza.\n\n— Futuros`,
      en: `Thanks for subscribing to Futuros data alerts.\n\nInterest: ${scope}.\n\nAutomatic weekly email delivery is in preparation: you are on the list and we will write with the first issue. Meanwhile you can read the "what changed" digest (the largest recent moves, each cited) at futuros.xyz/api/alerts-digest. Per-topic/country filtering is on the way; for now the digest is regional.\n\nEvery Futuros figure resolves to a cited source. See the full data health at futuros.xyz/confianza.\n\n— Futuros`,
      pt: `Obrigado por se inscrever nos alertas de dados da Futuros.\n\nInteresse: ${scope}.\n\nO envio automático semanal por email está em preparação: você entrou na lista e escrevemos com o primeiro número. Enquanto isso, o resumo de "o que mudou" (as maiores variações recentes, cada uma citada) está em futuros.xyz/api/alerts-digest. O filtro por tema/país está a caminho; por ora o resumo é regional.\n\nCada número da Futuros resolve para uma fonte citada. Veja a saúde de dados completa em futuros.xyz/confianza.\n\n— Futuros`,
    }[sub.lang],
  };
  const notify = notifyTo
    ? {
        to: notifyTo,
        subject: `[Futuros] New alert subscriber — ${scope}`,
        text: `New self-serve alert subscription.\n\nEmail: ${sub.email}\nCountry: ${sub.country ?? "(all)"}\nParameter: ${sub.parameter ?? "(all)"}\nLang: ${sub.lang}\n\nAdd to the weekly digest delivery list (no persistent store yet).`,
      }
    : undefined;
  return { confirm, notify };
}

type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{ ok: boolean; status: number }>;

/** POST one message to Mailgun's messages endpoint (form-encoded, Basic auth).
 *  Injectable fetch so the path is unit-testable without a network call. */
export async function sendMailgun(env: MailgunEnv, msg: MailMessage, fetchImpl: FetchLike): Promise<{ ok: boolean; status: number }> {
  const auth = "Basic " + btoa(`api:${env.apiKey}`);
  const body = new URLSearchParams({ from: env.from!, to: msg.to, subject: msg.subject, text: msg.text }).toString();
  return fetchImpl(`https://api.mailgun.net/v3/${env.domain}/messages`, {
    method: "POST",
    headers: { Authorization: auth, "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
}
