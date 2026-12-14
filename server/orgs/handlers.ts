// Organization endpoints. Rules live here, atomicity in the store.
//
//   GET    /api/orgs                      my organizations
//   POST   /api/orgs                      create (caller becomes owner)
//   PATCH  /api/orgs                      edit name / slug (admin+; slug once)
//   DELETE /api/orgs                      delete (owner; types the slug to confirm)
//   GET    /api/orgs/members?organizationId=   members (+ pending invitations for admin+)
//   POST   /api/orgs/members              leave | remove | role | transfer
//   POST   /api/orgs/invitations          invite by email (admin+)
//   DELETE /api/orgs/invitations          cancel a pending invitation (admin+)
//
// Every mutation: session + same-origin + per-user write budget, role check from
// `member` rows (never the session's active-org pointer), the audit row written
// AFTER success and awaited, 404 for an organization the caller is not in.
// Accepting an invitation and switching the active org stay with Better Auth
// (accept is audited by the plugin hook).

import { renderInvitationEmail } from "../auth/invitation-email.js";
import { auditCtx, authenticateRead, authenticateWrite, charge, readBody, type AccountHttpDeps } from "../auth/account-http.js";
import type { AuthEmailSender } from "../auth/email.js";
import { resolveAuthBaseUrl } from "../auth/env.js";
import { pickLocale } from "../auth/locale.js";
import { ORG_INVITATION_TTL_SEC, ORG_PENDING_INVITES_MAX } from "../auth/org-plugin.js";
import { roleSatisfies } from "../auth/org-roles.js";
import { json } from "../http/json.js";
import type { InviteView, MemberRow, MemberView, OrgRole, OrgStore, OrgSummary } from "./store.js";

// [ASSUMPTION] v1 throttles; the spec asks for them without numbers.
export const ORG_WRITES_PER_MINUTE = 30;
export const ORG_CREATES_PER_USER_PER_DAY = 5;
export const ORGS_PER_USER_MAX = 20;
export const INVITES_PER_USER_PER_HOUR = 20;
export const INVITES_PER_ORG_PER_HOUR = 30;

export interface OrgsDeps extends AccountHttpDeps {
  store: OrgStore;
  sendEmail: AuthEmailSender;
}

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const EMAIL_RE = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[A-Za-z]{2,}$/;

export function cleanName(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const s = v.replace(/\s+/g, " ").trim();
  // eslint-disable-next-line no-control-regex
  return s.length >= 2 && s.length <= 80 && !/[\u0000-\u001f<>]/.test(s) ? s : null;
}

export function cleanSlug(v: unknown): string | null {
  return typeof v === "string" && v.length >= 2 && v.length <= 48 && SLUG_RE.test(v) ? v : null;
}

export function cleanEmail(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const s = v.trim().toLowerCase();
  return s.length <= 254 && EMAIL_RE.test(s) ? s : null;
}

const orgId = (v: unknown): string | null => (typeof v === "string" && ID_RE.test(v) ? v : null);

function publicOrg(o: OrgSummary) {
  return { id: o.id, name: o.name, slug: o.slug, role: o.role, slug_locked: o.slugLocked };
}

/** Caller's membership with at least `required`, or the Response to return. */
async function member(deps: OrgsDeps, organizationId: string, userId: string, required: OrgRole): Promise<MemberRow | Response> {
  const m = await deps.store.findMember(organizationId, userId);
  if (!m) return json({ error: "not_found" }, 404);
  if (!roleSatisfies(m.role, required)) return json({ error: "forbidden" }, 403);
  return m;
}

/* ── organizations ──────────────────────────────────────────────────────── */

export async function handleOrgsGet(req: Request, deps: OrgsDeps): Promise<Response> {
  const a = await authenticateRead(req, deps, "orgs-read");
  if ("response" in a) return a.response;
  return json({ ok: true, organizations: (await deps.store.listForUser(a.user.id)).map(publicOrg) });
}

export async function handleOrgsPost(req: Request, deps: OrgsDeps): Promise<Response> {
  const a = await authenticateWrite(req, deps, "orgs-write", ORG_WRITES_PER_MINUTE);
  if ("response" in a) return a.response;
  const b = await readBody(req, 2_048);
  if ("response" in b) return b.response;
  const name = cleanName(b.body.name);
  const slug = cleanSlug(b.body.slug);
  if (!name || !slug) return json({ error: "bad_request" }, 400);

  const stop = await charge(deps, `org-create:${a.user.id}`, ORG_CREATES_PER_USER_PER_DAY, 24 * 60 * 60_000);
  if (stop) return stop;
  if ((await deps.store.listForUser(a.user.id)).length >= ORGS_PER_USER_MAX) return json({ error: "too_many_organizations" }, 409);

  const created = await deps.store.createOrg({ name, slug, ownerUserId: a.user.id });
  if (!created.ok) return json({ error: "slug_taken" }, 409);
  await deps.audit({ action: "org_created", actorUserId: a.user.id, organizationId: created.org.id, target: created.org.id, ...auditCtx(req, deps) });
  return json({ ok: true, organization: publicOrg(created.org) }, 201);
}

export async function handleOrgsPatch(req: Request, deps: OrgsDeps): Promise<Response> {
  const a = await authenticateWrite(req, deps, "orgs-write", ORG_WRITES_PER_MINUTE);
  if ("response" in a) return a.response;
  const b = await readBody(req, 2_048);
  if ("response" in b) return b.response;
  const id = orgId(b.body.organizationId);
  if (!id) return json({ error: "bad_request" }, 400);
  const m = await member(deps, id, a.user.id, "admin");
  if (m instanceof Response) return m;

  const patch: { name?: string; slug?: string } = {};
  if (b.body.name !== undefined) {
    const name = cleanName(b.body.name);
    if (!name) return json({ error: "bad_request" }, 400);
    patch.name = name;
  }
  if (b.body.slug !== undefined) {
    const slug = cleanSlug(b.body.slug);
    if (!slug) return json({ error: "bad_request" }, 400);
    patch.slug = slug;
  }
  const current = await deps.store.getOrg(id);
  if (!current) return json({ error: "not_found" }, 404);
  // Re-sending the current value is not an edit (and must not spend the one change).
  if (patch.slug === current.slug) delete patch.slug;
  if (patch.name === current.name) delete patch.name;
  if (!patch.name && !patch.slug) return json({ ok: true, unchanged: true });

  const done = await deps.store.updateOrg(id, patch);
  if (!done.ok) {
    const status = done.reason === "not_found" ? 404 : 409;
    return json({ error: done.reason }, status);
  }
  await deps.audit({
    action: "org_updated",
    actorUserId: a.user.id,
    organizationId: id,
    target: id,
    ...auditCtx(req, deps),
    meta: { name: patch.name !== undefined, slug: patch.slug !== undefined },
  });
  return json({ ok: true });
}

export async function handleOrgsDelete(req: Request, deps: OrgsDeps): Promise<Response> {
  const a = await authenticateWrite(req, deps, "orgs-write", ORG_WRITES_PER_MINUTE);
  if ("response" in a) return a.response;
  const b = await readBody(req, 1_024);
  if ("response" in b) return b.response;
  const id = orgId(b.body.organizationId);
  if (!id) return json({ error: "bad_request" }, 400);
  const m = await member(deps, id, a.user.id, "owner");
  if (m instanceof Response) return m;
  const current = await deps.store.getOrg(id);
  if (!current) return json({ error: "not_found" }, 404);
  if (b.body.confirm !== current.slug) return json({ error: "confirm_mismatch" }, 400);

  const done = await deps.store.deleteOrg(id);
  if (!done) return json({ error: "not_found" }, 404);
  await deps.audit({ action: "org_deleted", actorUserId: a.user.id, target: id, ...auditCtx(req, deps), meta: { returned: done.returned } });
  return json({ ok: true, returned: done.returned });
}

/* ── members ────────────────────────────────────────────────────────────── */

function publicMember(m: MemberView, showEmail: boolean) {
  return { member_id: m.memberId, user_id: m.userId, name: m.name, email: showEmail ? m.email : null, role: m.role };
}
function publicInvite(i: InviteView) {
  return { id: i.id, email: i.email, role: i.role, expires_at: i.expiresAt.toISOString() };
}

export async function handleMembersGet(req: Request, deps: OrgsDeps): Promise<Response> {
  const a = await authenticateRead(req, deps, "orgs-read");
  if ("response" in a) return a.response;
  const id = orgId(new URL(req.url).searchParams.get("organizationId"));
  if (!id) return json({ error: "bad_request" }, 400);
  const m = await member(deps, id, a.user.id, "member");
  if (m instanceof Response) return m;
  const isAdmin = roleSatisfies(m.role, "admin");
  const [org, members, invites] = await Promise.all([
    deps.store.getOrg(id),
    deps.store.listMembers(id),
    isAdmin ? deps.store.listPendingInvites(id) : Promise.resolve([] as InviteView[]),
  ]);
  if (!org) return json({ error: "not_found" }, 404);
  return json({
    ok: true,
    organization: { id: org.id, name: org.name, slug: org.slug, slug_locked: org.slugLocked },
    my_role: m.role,
    members: members.map((x) => publicMember(x, isAdmin)),
    invitations: invites.map(publicInvite),
  });
}

const MEMBER_ACTIONS = ["leave", "remove", "role", "transfer"] as const;
const ROLES: readonly OrgRole[] = ["owner", "admin", "member"];

export async function handleMembersPost(req: Request, deps: OrgsDeps): Promise<Response> {
  const a = await authenticateWrite(req, deps, "orgs-write", ORG_WRITES_PER_MINUTE);
  if ("response" in a) return a.response;
  const b = await readBody(req, 2_048);
  if ("response" in b) return b.response;
  const id = orgId(b.body.organizationId);
  const action = b.body.action;
  if (!id || typeof action !== "string" || !(MEMBER_ACTIONS as readonly string[]).includes(action)) return json({ error: "bad_request" }, 400);
  const actor = await member(deps, id, a.user.id, "member");
  if (actor instanceof Response) return actor;
  const ctx = auditCtx(req, deps);

  if (action === "leave") {
    const out = await deps.store.removeMember(id, a.user.id);
    if (!out.ok) return json({ error: out.reason }, out.reason === "last_owner" ? 409 : 404);
    await deps.audit({ action: "org_member_left", actorUserId: a.user.id, organizationId: id, target: a.user.id, ...ctx, meta: { detached: out.detached } });
    return json({ ok: true, detached: out.detached });
  }

  const targetId = orgId(b.body.userId);
  if (!targetId) return json({ error: "bad_request" }, 400);
  const target = await deps.store.findMember(id, targetId);
  if (!target) return json({ error: "not_found" }, 404);

  if (action === "remove") {
    if (targetId === a.user.id) return json({ error: "use_leave" }, 400);
    if (!roleSatisfies(actor.role, "admin")) return json({ error: "forbidden" }, 403);
    // Admins manage plain members only; owners manage everyone.
    if (!roleSatisfies(actor.role, "owner") && roleSatisfies(target.role, "admin")) return json({ error: "forbidden" }, 403);
    const out = await deps.store.removeMember(id, targetId);
    if (!out.ok) return json({ error: out.reason }, out.reason === "last_owner" ? 409 : 404);
    await deps.audit({ action: "org_member_removed", actorUserId: a.user.id, organizationId: id, target: targetId, ...ctx, meta: { detached: out.detached } });
    return json({ ok: true, detached: out.detached });
  }

  if (!roleSatisfies(actor.role, "owner")) return json({ error: "forbidden" }, 403);

  if (action === "role") {
    const newRole = b.body.role;
    if (typeof newRole !== "string" || !(ROLES as readonly string[]).includes(newRole)) return json({ error: "bad_request" }, 400);
    if (targetId === a.user.id) return json({ error: "use_transfer" }, 400);
    const out = await deps.store.setRole(id, targetId, newRole as OrgRole);
    if (!out.ok) return json({ error: out.reason }, out.reason === "last_owner" ? 409 : 404);
    await deps.audit({ action: "org_role_changed", actorUserId: a.user.id, organizationId: id, target: targetId, ...ctx, meta: { from: target.role, to: newRole } });
    return json({ ok: true });
  }

  // transfer: promote first (always safe), then step down (guarded: another owner exists now).
  if (targetId === a.user.id) return json({ error: "bad_request" }, 400);
  const promoted = await deps.store.setRole(id, targetId, "owner");
  if (!promoted.ok) return json({ error: promoted.reason }, promoted.reason === "last_owner" ? 409 : 404);
  const stepped = await deps.store.setRole(id, a.user.id, "admin");
  await deps.audit({
    action: "org_ownership_transferred",
    actorUserId: a.user.id,
    organizationId: id,
    target: targetId,
    ...ctx,
    meta: { stepped_down: stepped.ok },
  });
  return json({ ok: true, stepped_down: stepped.ok });
}

/* ── invitations ────────────────────────────────────────────────────────── */

export async function handleInvitationsPost(req: Request, deps: OrgsDeps): Promise<Response> {
  const a = await authenticateWrite(req, deps, "orgs-write", ORG_WRITES_PER_MINUTE);
  if ("response" in a) return a.response;
  const b = await readBody(req, 2_048);
  if ("response" in b) return b.response;
  const id = orgId(b.body.organizationId);
  const email = cleanEmail(b.body.email);
  const role = b.body.role === "admin" ? "admin" : b.body.role === "member" || b.body.role === undefined ? "member" : null;
  if (!id || !email || !role) return json({ error: "bad_request" }, 400);
  const m = await member(deps, id, a.user.id, "admin");
  if (m instanceof Response) return m;

  // Invites send mail to arbitrary addresses: throttle per user AND per org.
  const stopUser = await charge(deps, `org-invite-user:${a.user.id}`, INVITES_PER_USER_PER_HOUR, 60 * 60_000);
  if (stopUser) return stopUser;
  const stopOrg = await charge(deps, `org-invite-org:${id}`, INVITES_PER_ORG_PER_HOUR, 60 * 60_000);
  if (stopOrg) return stopOrg;

  const org = await deps.store.getOrg(id);
  if (!org) return json({ error: "not_found" }, 404);
  const expiresAt = new Date(deps.now().getTime() + ORG_INVITATION_TTL_SEC * 1000);
  const created = await deps.store.createInvite({
    organizationId: id,
    email,
    role,
    inviterId: a.user.id,
    expiresAt,
    maxPending: ORG_PENDING_INVITES_MAX,
  });
  if (!created.ok) {
    const error = created.reason === "cap" ? "invite_cap" : created.reason === "duplicate" ? "already_invited" : "already_member";
    return json({ error }, 409);
  }

  // Invitee's stored locale, else the inviter's. Awaited: a lost invitation
  // must be visible to the inviter, and the audit row records the failure.
  const lang = (await deps.store.localeOfEmail(email)) ?? pickLocale(a.user.locale);
  const url = `${resolveAuthBaseUrl(deps.env)}/invite/${created.invite.id}`;
  const mail = renderInvitationEmail(lang, {
    orgName: org.name,
    inviterName: a.user.name || a.user.email,
    url,
    role,
    expiresDays: ORG_INVITATION_TTL_SEC / 86_400,
  });
  const sent = await deps.sendEmail({ to: email, ...mail });
  if (!sent.ok) {
    await deps.store.cancelInvite(id, created.invite.id);
    await deps.audit({ action: "org_invite_email_failed", actorUserId: a.user.id, organizationId: id, target: created.invite.id, ...auditCtx(req, deps), meta: { error: sent.error } });
    return json({ error: "email_failed" }, 502);
  }
  await deps.audit({ action: "org_invite_created", actorUserId: a.user.id, organizationId: id, target: created.invite.id, ...auditCtx(req, deps), meta: { role } });
  return json({ ok: true, invitation: publicInvite(created.invite) }, 201);
}

export async function handleInvitationsDelete(req: Request, deps: OrgsDeps): Promise<Response> {
  const a = await authenticateWrite(req, deps, "orgs-write", ORG_WRITES_PER_MINUTE);
  if ("response" in a) return a.response;
  const b = await readBody(req, 1_024);
  if ("response" in b) return b.response;
  const id = orgId(b.body.organizationId);
  const invitationId = orgId(b.body.invitationId);
  if (!id || !invitationId) return json({ error: "bad_request" }, 400);
  const m = await member(deps, id, a.user.id, "admin");
  if (m instanceof Response) return m;
  if (!(await deps.store.cancelInvite(id, invitationId))) return json({ error: "not_found" }, 404);
  await deps.audit({ action: "org_invite_cancelled", actorUserId: a.user.id, organizationId: id, target: invitationId, ...auditCtx(req, deps) });
  return json({ ok: true });
}
