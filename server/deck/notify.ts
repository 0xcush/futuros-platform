// Best-effort side effects after a deck gate submit. Neither path may fail
// the unlock: the cookie is the viewer's session, the list is the record.

import { readMailgunEnv, mailgunConfigured, sendMailgun } from "../alerts/subscribe.js";
import { emailDomain, hashedAnalyticsId, type DeckLead } from "./session.js";

const POSTHOG_KEY = "phc_YOUR_POSTHOG_PROJECT_KEY";
const POSTHOG_HOST = "https://us.i.posthog.com";

type FetchLike = (url: string, init: RequestInit) => Promise<{ ok: boolean; status: number }>;

function withTimeout(ms: number): { signal: AbortSignal; cancel: () => void } {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  return { signal: ctrl.signal, cancel: () => clearTimeout(t) };
}

/** One mail to Marcus (or DECK_NOTIFY_EMAIL) when Mailgun is already configured. */
export async function notifyDeckLead(
  env: Record<string, string | undefined>,
  lead: DeckLead,
  fetchImpl: FetchLike,
): Promise<boolean> {
  const mg = readMailgunEnv(env);
  if (!mailgunConfigured(mg)) return false;
  const to = env.DECK_NOTIFY_EMAIL?.trim() || "marcus@futuros.xyz";
  const who = [lead.name, lead.company].filter(Boolean).join(", ");
  const text =
    `Someone opened the Futuros deck.\n\n` +
    `Email: ${lead.email}\n` +
    (who ? `Name: ${who}\n` : "") +
    `When: ${lead.at}\n` +
    (lead.lang ? `Language: ${lead.lang}\n` : "") +
    (lead.referrer ? `Referrer: ${lead.referrer}\n` : "") +
    (lead.user_agent ? `User-Agent: ${lead.user_agent}\n` : "") +
    `\nThe durable list is the Redis key deck:viewers:v1 (Upstash).`;
  const budget = withTimeout(4_000);
  try {
    const res = await sendMailgun(mg, { to, subject: `[Futuros] Deck view: ${lead.email}`, text }, async (url, init) => {
      const r = await fetchImpl(url, { ...init, signal: budget.signal });
      return { ok: r.ok, status: r.status };
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    budget.cancel();
  }
}

/**
 * Server capture so an ad blocker cannot drop the submit. `via: "api"` lets a
 * funnel exclude the duplicate the browser also sends as `via: "client"`.
 * Person properties include the email the visitor typed; the event itself
 * carries only the domain.
 */
export async function captureDeckSubmit(
  lead: DeckLead,
  fetchImpl: FetchLike,
  env: Record<string, string | undefined>,
): Promise<boolean> {
  // Same rule as the browser SDK: only the production domain should create
  // people. Local dev and preview deploys would otherwise write test emails
  // into the live PostHog project.
  if (env.VERCEL_ENV !== "production") return false;
  const distinct = hashedAnalyticsId(lead.email);
  const budget = withTimeout(2_000);
  try {
    const res = await fetchImpl(`${POSTHOG_HOST}/capture/`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: budget.signal,
      body: JSON.stringify({
        api_key: POSTHOG_KEY,
        event: "deck_email_submit",
        distinct_id: distinct,
        properties: {
          via: "api",
          email_domain: emailDomain(lead.email),
          has_name: !!lead.name,
          has_company: !!lead.company,
          ...(lead.lang ? { lang: lead.lang } : {}),
          $set: {
            email: lead.email,
            identify_reason: "deck",
            ...(lead.name ? { name: lead.name } : {}),
            ...(lead.company ? { company: lead.company } : {}),
          },
        },
      }),
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    budget.cancel();
  }
}
