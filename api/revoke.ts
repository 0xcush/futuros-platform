// Vercel function: revoke a data-trust contribution (consent was promised revocable).
//   POST /api/revoke → { contribution_id, email } → verify the email hashes to the
//                      pledge's stored contributor_id, then append a revocation tombstone.
//
// Append-only by design: the original receipt is NEVER mutated or deleted; a revocation
// is a sibling record that computeStats subtracts at read time. Ownership is proven by
// recomputing the salted pseudonymous contributor_id from the submitted email (the raw
// email is never stored). Same runtime shape + honest-when-unconfigured contract as
// api/contribute.ts: with no store, a revoke is a no-op that says so (never a 500).

import { makeJson } from "../server/http/json.js";
import { makeRevocation, matchingSalt, saltCandidates } from "../server/trust/ledger.js";
import { readUpstashEnv, upstashConfigured, findRecordById, appendRevocation } from "../server/trust/store.js";
import { rateLimit } from "../server/http/rate-limit.js";
import { clientIp } from "../server/http/client-ip.js";
import { readJsonLimited, BodyTooLargeError } from "../server/http/body-limit.js";

export const config = { maxDuration: 30 };

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/;
const CONTRIB_ID_RE = /^d_[0-9a-f]{24}$/;

const json = makeJson({ "Content-Type": "application/json", "Cache-Control": "no-store" });

const ENV = () => process.env as Record<string, string | undefined>;

export async function POST(req: Request): Promise<Response> {
  // Oracle hardening: the ownership check below answers 200/403 depending on
  // whether an email matches a pledge, so an unthrottled endpoint doubles as an
  // email-ownership oracle. Per-IP limit before any work, mirroring
  // api/contribute.ts but tighter (5/min): revocation is a rare human action.
  const rl = await rateLimit(`revoke:${clientIp(req)}`, { max: 5, windowMs: 60_000 });
  if (rl.limited) return json({ ok: false, error: "rate_limited", retry_after: rl.retryAfter }, 429);

  let body: unknown;
  try {
    body = await readJsonLimited(req);
  } catch (e) {
    if (e instanceof BodyTooLargeError) return json({ ok: false, error: "request body too large" }, 413);
    return json({ ok: false, error: "invalid JSON body" }, 400);
  }

  const b = (body || {}) as Record<string, unknown>;
  const contribution_id = typeof b.contribution_id === "string" ? b.contribution_id.trim() : "";
  const email = typeof b.email === "string" ? b.email.trim().toLowerCase() : "";
  if (!CONTRIB_ID_RE.test(contribution_id)) return json({ ok: false, error: "a valid contribution_id is required" }, 400);
  if (!EMAIL_RE.test(email)) return json({ ok: false, error: "a valid email is required" }, 400);

  const e = readUpstashEnv(ENV());
  // Honest offline behavior: with no store there are no records, so revocation is a
  // no-op. Report it plainly rather than 500 or pretend success.
  if (!upstashConfigured(e)) return json({ ok: false, persisted: false, reason: "store_not_configured" }, 200);

  // Candidate salts: current TRUST_ID_SALT + any retained previous ones, so a rotated
  // salt never bricks an old pledge's revocability.
  const salts = saltCandidates(ENV());
  // O(1) index lookup (HGET) with a legacy full-scan fallback — an old pledge can always
  // be revoked without LRANGE-ing the whole ledger on the hot path.
  const target = await findRecordById(e, contribution_id, fetch as never);
  if (!target) return json({ ok: false, error: "contribution_not_found" }, 404);

  // Ownership: the submitted email must recompute to the pledge's stored contributor_id,
  // verified against the record's OWN salt (matched by its stamped salt_version).
  const ownerSalt = matchingSalt(target, email, salts);
  if (!ownerSalt) return json({ ok: false, error: "ownership_not_verified" }, 403);

  const rev = makeRevocation(contribution_id, email, new Date().toISOString(), ownerSalt);
  const append = await appendRevocation(e, rev, fetch as never);
  return json({
    ok: true,
    revoked: rev,
    persisted: append.ok,
    ...(append.ok ? {} : { reason: append.error || "store_not_configured" }),
  });
}
