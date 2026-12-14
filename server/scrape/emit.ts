// Flag delivery — where a detection becomes something an operator can read.
// Three channels, all existing stack, all best-effort and non-throwing:
//   1. PostHog server-side capture (`scrape_flag` events) — the queryable
//      record. Filter `event = scrape_flag` in Activity; see README for recipes.
//   2. ALERTS_WEBHOOKS fan-out — same env + JSON-POST pattern as the Monday
//      anomaly digest (api/alerts-digest.ts), source: "futuros-scrape".
//   3. Mailgun ops email — reuses readMailgunEnv/sendMailgun from
//      server/alerts/subscribe.ts (pure fetch + btoa, safe on the edge runtime).
// Channels 2–3 fire only for alert-severity flags and are deduped store-side
// (one alert per ip+flag per SCRAPE_ALERT_TTL_SEC, default 6 h) so a sustained
// scrape can't flood the inbox.
//
// Privacy: the raw IP goes ONLY to our own ops channels (webhook/email). The
// PostHog event carries a salted hash (stable join key, not reversible without
// the salt) — same posture as the trust ledger's pseudonymous contributor ids —
// and in production it carries NO hash at all rather than one salted with the
// public in-repo default (see hashIp). Events set $process_person_profile:false
// so no person profiles accrete.

import { readMailgunEnv, mailgunConfigured, sendMailgun } from "../alerts/subscribe.js";
import { scrapeWriteEnabled } from "../http/env-levers.js";
import { rateLimit } from "../http/rate-limit.js";
import type { UaClass } from "./known-agents.js";
import type { PathClass } from "./classify.js";
import type { WindowCounts } from "./store.js";
import type { ScrapeFlag } from "./signals.js";

// Same PostHog project as the client bundle — the key there is deliberately
// hardcoded too (src/lib/analytics.ts documents why: the Vercel VITE_POSTHOG_KEY
// env var is stale from a deleted project and is ignored). A phc_ project key is
// public by design (it ships in the client JS); SCRAPE_POSTHOG_KEY overrides.
const POSTHOG_KEY = "phc_YOUR_POSTHOG_PROJECT_KEY";
const POSTHOG_HOST = "https://us.i.posthog.com";

/** Ops-alert ceiling: total alert emails/webhook posts per hour, all clients.
 *  Override with SCRAPE_ALERT_MAX_PER_HOUR. */
const ALERT_MAX_PER_HOUR_DEFAULT = 20;
const ALERT_BUDGET_WINDOW_MS = 60 * 60 * 1000;
const ALERT_BUDGET_KEY = "scrape-alert:global";

export interface ScrapeEvent {
  flag: ScrapeFlag;
  ip: string;
  ipHash: string;
  uaCls: UaClass;
  agent: string | null;
  ua: string;
  pathCls: PathClass;
  path: string;
  counts: WindowCounts;
  fingerprint: string[];
  windowStart: number;
}

type FetchLike = (url: string, init: RequestInit) => Promise<{ ok: boolean; status: number }>;

/** Deliver (write) only when SCRAPE_WRITE_ENABLED=true AND production.
 *  Observe/count stays on; unset flag keeps the pipeline observe-only. */
export function shouldDeliver(env: Record<string, string | undefined> = process.env): boolean {
  return (
    scrapeWriteEnabled(env) &&
    env.VERCEL_ENV === "production" &&
    env.SCRAPE_OBS_DISABLED !== "1"
  );
}

/** Salted, truncated SHA-256 of the client IP (Web Crypto — edge-safe).
 *
 *  The in-repo default salt is PUBLIC — it is committed here — so a hash built
 *  with it is not pseudonymous at all: the IPv4 preimage space is 2^32, minutes
 *  of compute for anyone holding the repo, and the hash is exactly what we ship
 *  to a third party (PostHog). So the default salt is a DEV-ONLY convenience
 *  and production refuses it: with SCRAPE_HASH_SALT unset on a production
 *  deployment this returns "" and callers omit the field.
 *
 *  Omitting beats dropping the event. The detector's whole value is the record
 *  in PostHog (the documented triage surface, server/scrape/README.md); a
 *  missing env var must degrade the join key, never blind the detector, and the
 *  ops alert still carries the raw IP for triage. Non-production keeps the
 *  default salt because nothing is delivered off-box there (shouldDeliver).
 *  Set SCRAPE_HASH_SALT in Vercel production to restore the join key. */
export async function hashIp(
  ip: string,
  env: Record<string, string | undefined> = process.env,
): Promise<string> {
  const salt = env.SCRAPE_HASH_SALT || "";
  if (!salt) {
    if (env.VERCEL_ENV === "production") return "";
    return hashWith("futuros-scrape-v1", ip);
  }
  return hashWith(salt, ip);
}

async function hashWith(salt: string, ip: string): Promise<string> {
  const bytes = new TextEncoder().encode(`${salt}:${ip}`);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
    .slice(0, 16);
}

/** PostHog capture — every flag, info and alert. Never throws. */
export async function captureFlag(
  ev: ScrapeEvent,
  env: Record<string, string | undefined> = process.env,
  fetchImpl: FetchLike = fetch,
): Promise<void> {
  const host = (env.SCRAPE_POSTHOG_HOST || POSTHOG_HOST).replace(/\/+$/, "");
  // An empty hash means hashIp refused the public default salt (production
  // without SCRAPE_HASH_SALT). Ship the event anyway — every other property is
  // the detection — but carry no pseudo-identifier: a shared literal
  // distinct_id, and no ip_hash property at all, so nothing in PostHog can be
  // mistaken for a per-client join key that isn't one.
  const identified = ev.ipHash !== "";
  const body = {
    api_key: env.SCRAPE_POSTHOG_KEY || POSTHOG_KEY,
    event: "scrape_flag",
    distinct_id: identified ? `scrape:${ev.ipHash}` : "scrape:unsalted",
    timestamp: new Date().toISOString(),
    properties: {
      // snake_case props, no PII — the repo-wide track() convention.
      $process_person_profile: false,
      flag: ev.flag.flag,
      severity: ev.flag.severity,
      reason: ev.flag.reason,
      ua_class: ev.uaCls,
      agent: ev.agent,
      ua: ev.ua.slice(0, 300),
      path_class: ev.pathCls,
      path: ev.path.slice(0, 200),
      ...(identified ? { ip_hash: ev.ipHash } : {}),
      fingerprint: ev.fingerprint,
      window_start: new Date(ev.windowStart).toISOString(),
      pages: ev.counts.pages,
      api_files: ev.counts.apiFiles,
      data_files: ev.counts.dataFiles,
      mcp_calls: ev.counts.mcp,
      bulk_gets: ev.counts.bulk,
      notable_reqs: ev.counts.notable,
      tripwire_hits: ev.counts.tripwire,
    },
  };
  try {
    await fetchImpl(`${host}/capture/`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    /* observation must never become a failure */
  }
}

/** Hourly ceiling on the ops-alert leg — how many emails/webhook posts the
 *  detector may push in total, across ALL clients, per hour.
 *
 *  WHY, beyond the per-IP dedup: markOnce dedups per ip+flag, which bounds a
 *  single scraper but bounds nothing at all against many. One unauthenticated
 *  GET of the tripwire path is enough to earn an ops email plus the full
 *  webhook fan-out, so anyone rotating source IPs — trivial, and the tripwire
 *  path is published in robots.txt — turns our own detector into a mail-bomb
 *  aimed at the operator's inbox and our Mailgun quota, which is worse than the
 *  scrape: it buries the real alerts among the manufactured ones.
 *
 *  This caps ONLY the push notification. captureFlag (PostHog) stays uncapped
 *  on purpose: it is the documented triage surface (server/scrape/README.md),
 *  so under an alert flood the operator loses the ping, never the record.
 *  Returns true when the alert may be sent. Never throws (rateLimit falls back
 *  to its in-memory limiter on any store error). */
export async function takeAlertBudget(
  env: Record<string, string | undefined> = process.env,
): Promise<boolean> {
  const n = Number.parseInt(env.SCRAPE_ALERT_MAX_PER_HOUR ?? "", 10);
  const max = Number.isFinite(n) && n > 0 ? n : ALERT_MAX_PER_HOUR_DEFAULT;
  const { limited } = await rateLimit(ALERT_BUDGET_KEY, {
    max,
    windowMs: ALERT_BUDGET_WINDOW_MS,
  });
  return !limited;
}

/** Ops alert (webhooks + Mailgun) — alert-severity flags only, pre-deduped by
 *  the caller via store.markOnce and budgeted by takeAlertBudget. Never
 *  throws. */
export async function alertFlag(
  ev: ScrapeEvent,
  env: Record<string, string | undefined> = process.env,
  fetchImpl: FetchLike = fetch,
): Promise<void> {
  const payload = {
    source: "futuros-scrape",
    generated_at: new Date().toISOString(),
    flag: ev.flag.flag,
    severity: ev.flag.severity,
    reason: ev.flag.reason,
    ip: ev.ip,
    ip_hash: ev.ipHash || null, // null when production has no SCRAPE_HASH_SALT
    ua_class: ev.uaCls,
    agent: ev.agent,
    ua: ev.ua.slice(0, 300),
    path: ev.path.slice(0, 200),
    counts: ev.counts,
    window_start: new Date(ev.windowStart).toISOString(),
  };

  const hooks = (env.ALERTS_WEBHOOKS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const sends: Promise<unknown>[] = hooks.map((url) =>
    fetchImpl(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }).catch(() => undefined),
  );

  const mg = readMailgunEnv(env);
  if (mailgunConfigured(mg) && mg.notify) {
    const subject = `[Futuros] Scrape flag: ${ev.flag.flag} — ${ev.agent ?? ev.uaCls} — ${ev.ip}`;
    const text =
      `Scrape/AI-copy flag on futuros.xyz.\n\n` +
      `Flag: ${ev.flag.flag} (${ev.flag.severity})\n` +
      `Reason: ${ev.flag.reason}\n` +
      `IP: ${ev.ip}${ev.ipHash ? ` (hash ${ev.ipHash})` : " (no hash — set SCRAPE_HASH_SALT)"}\n` +
      `UA class: ${ev.uaCls}${ev.agent ? ` (${ev.agent})` : ""}\n` +
      `UA: ${ev.ua.slice(0, 300)}\n` +
      `Path: ${ev.path.slice(0, 200)}\n` +
      `Window since: ${new Date(ev.windowStart).toISOString()}\n` +
      `Counts: pages=${ev.counts.pages} api=${ev.counts.apiFiles} data=${ev.counts.dataFiles} ` +
      `mcp=${ev.counts.mcp} bulk=${ev.counts.bulk} notable=${ev.counts.notable} tripwire=${ev.counts.tripwire}\n\n` +
      `Triage: server/scrape/README.md (PostHog: event = scrape_flag, ip_hash above).`;
    sends.push(
      sendMailgun(mg, { to: mg.notify, subject, text }, fetchImpl as never).catch(() => undefined),
    );
  }

  await Promise.all(sends);
}
