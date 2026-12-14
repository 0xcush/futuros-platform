// Vercel function: the data trust's contribution front door.
//   GET  /api/contribute → { configured, stats }  (public contributor/provenance registry)
//   POST /api/contribute → validate + consent-gate a pledge, score it, issue a
//                          hash-verifiable provenance RECEIPT, append it to the
//                          durable ledger.
//
// Same runtime shape as api/chat.ts / api/alerts-subscribe.ts: Node runtime, Web
// fetch-style NAMED exports, `.js` imports (native ESM). Honest when the ledger store
// is unconfigured — the contributor still receives a valid receipt; we just report
// persisted:false / reason:"store_not_configured" rather than pretend it was written.

import { makeJson } from "../server/http/json.js";
import {
  validateContribution,
  scoreContribution,
  makeReceipt,
  toLedgerRecord,
  computeStats,
  emptyStats,
  revokedIdSet,
  contributionDedupeKey,
  contributorId,
} from "../server/trust/ledger.js";
import { readUpstashEnv, upstashConfigured, appendRecord, readRecords, readRevocations, claimDedupeKey, releaseDedupeKey } from "../server/trust/store.js";
import { readMailgunEnv, mailgunConfigured, sendMailgun } from "../server/alerts/subscribe.js";
import { rateLimit } from "../server/http/rate-limit.js";
import { clientIp } from "../server/http/client-ip.js";
import { readJsonLimited, BodyTooLargeError } from "../server/http/body-limit.js";

const READ_WINDOW = 500; // matches readRecords' default window — see stats.window below

export const config = { maxDuration: 30 };

const json = makeJson({ "Content-Type": "application/json", "Cache-Control": "no-store" });

// Aggregate stats are the same for every anonymous viewer, so successful GETs ride a
// short shared CDN cache (mirrors api/backlog.ts) instead of no-store — each edge hit
// otherwise costs two uncached Upstash LRANGEs, an easy quota-exhaustion loop. The
// POST path (receipts) MUST stay no-store.
const STATS_CACHE = { "Cache-Control": "public, max-age=0, s-maxage=60, stale-while-revalidate=300" };

const ENV = () => process.env as Record<string, string | undefined>;

export async function GET(req: Request): Promise<Response> {
  // Read-side abuse guard: every stats read does two uncached Upstash LRANGE reads (up
  // to 500 records + revocations), so an unthrottled curl loop burns the store quota.
  const rl = await rateLimit(`contribute-stats:${clientIp(req)}`, { max: 30, windowMs: 60_000 });
  if (rl.limited) return json({ ok: false, error: "rate_limited", retry_after: rl.retryAfter }, 429);

  const e = readUpstashEnv(ENV());
  if (!upstashConfigured(e)) return json({ configured: false, stats: emptyStats() }, 200, STATS_CACHE);
  const [records, revocations] = await Promise.all([readRecords(e, fetch as never), readRevocations(e, fetch as never)]);
  const stats = computeStats(records, revokedIdSet(revocations));
  // Honest labelling: aggregates are over the bounded read window, not the all-time total.
  stats.window = { limit: READ_WINDOW, complete: records.length < READ_WINDOW };
  return json({ configured: true, stats }, 200, STATS_CACHE);
}

export async function POST(req: Request): Promise<Response> {
  // Anti-flood: per-IP rate limit before we do any work.
  const rl = await rateLimit(`contribute:${clientIp(req)}`, { max: 10, windowMs: 60_000 });
  if (rl.limited) return json({ ok: false, error: "rate_limited", retry_after: rl.retryAfter }, 429);

  let body: unknown;
  try {
    body = await readJsonLimited(req);
  } catch (e) {
    if (e instanceof BodyTooLargeError) return json({ ok: false, error: "request body too large" }, 413);
    return json({ ok: false, error: "invalid JSON body" }, 400);
  }

  const v = validateContribution(body);
  if (!v.ok) return json({ ok: false, error: v.error }, 400);

  // Deployment fail-safe: on a real deployment (VERCEL set at request time) an unset
  // TRUST_ID_SALT would pseudonymize contributor emails with the committed PUBLIC
  // fallback salt — an offline-dictionary-testable hash. Refuse to issue receipts
  // instead of degrading silently. Enforced HERE at the request boundary, not inside
  // the pure ledger module: Vercel sets VERCEL=1 during builds too, and prebuild runs
  // the test suite, so an env-reading throw in ledger.ts would redden every deploy.
  // /api/revoke keeps its saltCandidates() fallback so legacy pledges stay revocable.
  const idSalt = ENV().TRUST_ID_SALT?.trim() || undefined;
  if (process.env.VERCEL && !idSalt) {
    return json(
      { ok: false, error: "server_misconfigured: TRUST_ID_SALT is required on deployments" },
      500,
    );
  }

  // Anti-flood, second axis: the per-IP limit above is the only cap on a path that
  // writes the DURABLE ledger and pages the operator by email, and an IP is free to
  // rotate. The dedupe key covers (contributor, title, description), so one character
  // of drift in the title makes every pledge "new" — an attacker cycling IPs could
  // pad the ledger and flood the operator's inbox indefinitely. Cap the contributor
  // too. The key is the PSEUDONYMOUS contributor id, never the raw email: rate-limit
  // keys are written to a third-party Redis and surface in error paths, and the whole
  // point of the trust's design is that a contributor's address never leaves this
  // request. Computed after the salt gate above so a deployment can never key on the
  // public fallback salt. 8/hour is well above a real institution pledging a handful
  // of datasets in one sitting, and far below a useful flood.
  const rlContributor = await rateLimit(`contribute-addr:${contributorId(v.sub.email, idSalt)}`, {
    max: 8,
    windowMs: 3_600_000,
  });
  if (rlContributor.limited) {
    return json({ ok: false, error: "rate_limited", retry_after: rlContributor.retryAfter }, 429);
  }

  const score = scoreContribution(v.sub);
  const issuedAt = new Date().toISOString();
  const nonce = (globalThis.crypto?.randomUUID?.() ?? `${issuedAt}-${Math.random()}`).slice(0, 36);
  // Optional issuer authentication: with TRUST_RECEIPT_HMAC_KEY set, the receipt is
  // schema v2 and carries an HMAC-SHA256 signature over receipt_hash. The key is
  // passed straight through and never logged; unset → exact v1 receipts.
  const receipt = makeReceipt(v.sub, score, issuedAt, nonce, idSalt, ENV().TRUST_RECEIPT_HMAC_KEY);
  const record = toLedgerRecord(v.sub, receipt);

  // Persist to the durable ledger if configured; otherwise still return the receipt.
  // Dedupe an identical (contributor, title, description) pledge so a flood of repeats
  // can't inflate the ledger — the contributor still gets their receipt.
  const upstash = readUpstashEnv(ENV());
  const dedupeKey = contributionDedupeKey(v.sub, idSalt);
  const dedupe = await claimDedupeKey(upstash, dedupeKey, fetch as never);
  const append = dedupe.fresh
    ? await appendRecord(upstash, record, fetch as never)
    : { ok: false as const, error: "duplicate" };
  // We claimed the dedupe slot BEFORE the durable append. If the append then failed
  // (a transient RPUSH error, not a real duplicate), release the claim so an identical
  // retry can still persist — otherwise the pledge is stranded forever as a phantom
  // "duplicate" that never actually landed.
  if (dedupe.fresh && !append.ok) {
    await releaseDedupeKey(upstash, dedupeKey, fetch as never);
  }

  // Best-effort out-of-band notify (never blocks the response). The email is used ONLY
  // here — it is never written to the persistent ledger (privacy by design).
  const mg = readMailgunEnv(ENV());
  if (mailgunConfigured(mg) && mg.notify) {
    void sendMailgun(
      mg,
      {
        to: mg.notify,
        subject: `[Futuros] Data-trust contribution — ${v.sub.dataset_title}`,
        text:
          `New data-trust pledge.\n\n` +
          `Contributor: ${v.sub.contributor_name}${v.sub.contributor_org ? ` (${v.sub.contributor_org})` : ""}\n` +
          `Email: ${v.sub.email}\nTier: ${v.sub.tier}\nLicense: ${v.sub.license}\nPrivacy: ${v.sub.privacy}\n` +
          `Geographies: ${v.sub.geographies.join(", ") || "(region-wide)"}\nPillars: ${v.sub.pillars.join(", ") || "(cross-cutting)"}\n` +
          `Indigenous data: ${v.sub.indigenous_data ? "yes (CARE)" : "no"}\nPoints: ${receipt.points}\n\n` +
          `contribution_id: ${receipt.contribution_id}\nreceipt_hash: ${receipt.receipt_hash}\npersisted: ${append.ok}`,
      },
      fetch as never,
    ).catch(() => {});
  }

  return json({
    ok: true,
    receipt,
    persisted: append.ok,
    ...(append.ok ? {} : { reason: append.error || "store_not_configured" }),
  });
}
