import { authEmailConfigured, authSecret } from "../auth/env.js";
import { rateLimit } from "../http/rate-limit.js";
import { selfOrigin } from "../http/self-origin.js";
import { auditCtx, authenticate, json, requireWrite, type WorkspaceDeps } from "./deps.js";
import { buildExportBundle, splitExportBundle } from "./export.js";
import { exportReadyEmail } from "./export-mail.js";
import { EXPORT_TOKEN_TTL_MS, signExportToken, verifyExportToken } from "./export-token.js";
import { hashUserId } from "./ids.js";

/** POST: build the parts list now, email one signed link per part. */
export async function handleExportPost(req: Request, deps: WorkspaceDeps): Promise<Response> {
  const a = await requireWrite(req, deps, "ws-export-write", 10);
  if ("response" in a) return a.response;
  const ctx = auditCtx(req, deps);
  const now = deps.now();
  const target = hashUserId(a.user.id, deps.env) || null;
  const secret = authSecret(deps.env);

  if (!secret || !authEmailConfigured(deps.env)) {
    await deps.audit({ action: "account_export_unavailable", actorUserId: a.user.id, target, ...ctx, meta: { secret: !!secret, mail: authEmailConfigured(deps.env) } });
    return json({ error: "not_configured" }, 503);
  }
  const rl = await rateLimit(`account-export:${a.user.id}`, { max: 1, windowMs: 60 * 60_000 });
  if (rl.limited) return json({ error: "rate_limited" }, 429, { "Retry-After": String(rl.retryAfter) });

  const profile = await deps.store.getUser(a.user.id);
  if (!profile || profile.deletedAt) return json({ error: "auth_required" }, 401);
  const parts = splitExportBundle(await buildExportBundle(deps.store, profile, now));
  const exp = now.getTime() + EXPORT_TOKEN_TTL_MS;
  const origin = selfOrigin(req);
  const links = parts.map((p) => `${origin}/api/account/export?token=${signExportToken({ uid: a.user.id, part: p.part_index, exp }, secret)}`);
  const expiresAt = new Date(exp).toISOString();
  const sent = await deps.sendEmail({ to: profile.email, ...exportReadyEmail(profile.locale, { links, expiresAt }) });
  await deps.audit({ action: sent.ok ? "account_export_requested" : "account_export_mail_failed", actorUserId: a.user.id, target, ...ctx, meta: { parts: parts.length } });
  if (!sent.ok) return json({ error: "mail_failed" }, 502);
  return json({ ok: true, parts: parts.length, expires_at: expiresAt }, 202);
}

/** GET: the link from the email. Two credentials, both required: a signed-in
 *  session whose user id equals the token's uid, AND the unexpired, untampered
 *  token. A forwarded or leaked link is useless to anyone else. */
export async function handleExportGet(req: Request, deps: WorkspaceDeps): Promise<Response> {
  const secret = authSecret(deps.env) ?? "";
  const token = new URL(req.url).searchParams.get("token") ?? "";
  const p = verifyExportToken(token, secret, deps.now().getTime());
  if (!p) return json({ error: "invalid_or_expired" }, 401);
  const a = await authenticate(req, deps, "ws-export-read", 30);
  if ("response" in a) return a.response;
  if (a.user.id !== p.uid) return json({ error: "wrong_account" }, 403);

  const user = await deps.store.getUser(p.uid);
  if (!user) return json({ error: "not_found" }, 404);
  if (user.deletedAt) return json({ error: "account_deleted" }, 410);

  const now = deps.now();
  const parts = splitExportBundle(await buildExportBundle(deps.store, user, now));
  const part = parts[p.part];
  if (!part) return json({ error: "part_not_found", parts_total: parts.length }, 404);
  await deps.audit({ action: "account_export_downloaded", actorUserId: user.id, target: hashUserId(user.id, deps.env) || null, ...auditCtx(req, deps), meta: { part: p.part } });

  const body = JSON.stringify(part);
  const date = now.toISOString().slice(0, 10);
  return new Response(body, {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="futuros-export-${date}-part${p.part + 1}of${parts.length}.json"`,
      "Cache-Control": "no-store",
    },
  });
}
