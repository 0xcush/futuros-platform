// Sharing saved items with an organization.
//
// Conversations are shared through PATCH /api/conversations/:id
// (`visibility`), which already goes through canEdit. /api/saved lives
// in server/account/ (owner-only), so the saved-item twin of that
// PATCH is served here:
//
//   GET   /api/orgs/saved?organizationId=   org-visible saved items (members only)
//   PATCH /api/orgs/saved                   { id, visibility: "org" | "private" }
//
// Same rules as the conversations PATCH: edit rights come from canEdit
// (owner, or org owner/admin for ownerless "former member" rows), org ids come
// from `member` rows (never from the session's active-org pointer), and sharing
// to "org" targets the ACTIVE org, which must be one the caller belongs to.
// Fold this into PATCH /api/saved when server/account/ is next opened.

import { json } from "../http/json.js";
import { auditCtx, authenticateRead, authenticateWrite, readBody, type AccountHttpDeps } from "../auth/account-http.js";
import { canEdit, type Membership, type ScopedRow } from "../auth/scope.js";

export const SAVED_WRITES_PER_MINUTE = 60;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ORG_RE = /^[A-Za-z0-9_-]{1,64}$/;

export interface SharedSavedRow extends ScopedRow {
  id: string;
  kind: string;
  name: string;
  updatedAt: Date;
}

export interface SavedShareStore {
  /** The caller's organizations, from member rows. */
  memberships(userId: string): Promise<Membership[]>;
  /** The row iff readable by the caller (owner, or org-visible in one of their orgs); soft-deleted rows excluded. */
  getVisible(id: string, userId: string, orgIds: readonly string[]): Promise<SharedSavedRow | null>;
  /** null when a private-row uniqueness rule (one live watchlist, ...) would be violated. */
  setVisibility(id: string, patch: { visibility: "private" | "org"; organizationId: string | null }): Promise<SharedSavedRow | null | "conflict">;
  listOrgShared(orgId: string): Promise<SharedSavedRow[]>;
}

export interface SavedShareDeps extends AccountHttpDeps {
  store: SavedShareStore;
}

function view(r: SharedSavedRow, userId: string, memberships: readonly Membership[]) {
  return {
    id: r.id,
    kind: r.kind,
    name: r.name,
    visibility: r.visibility,
    organization_id: r.organizationId,
    owner_user_id: r.ownerUserId,
    mine: canEdit(r, userId, memberships),
    updated_at: r.updatedAt.toISOString(),
  };
}

export async function handleSavedShareGet(req: Request, deps: SavedShareDeps): Promise<Response> {
  const a = await authenticateRead(req, deps, "orgs-saved-read");
  if ("response" in a) return a.response;
  const orgId = new URL(req.url).searchParams.get("organizationId") ?? "";
  if (!ORG_RE.test(orgId)) return json({ error: "bad_request" }, 400);
  const memberships = await deps.store.memberships(a.user.id);
  if (!memberships.some((m) => m.organizationId === orgId)) return json({ error: "not_found" }, 404);
  const rows = await deps.store.listOrgShared(orgId);
  return json({ ok: true, items: rows.map((r) => view(r, a.user.id, memberships)) });
}

export async function handleSavedSharePatch(req: Request, deps: SavedShareDeps): Promise<Response> {
  const a = await authenticateWrite(req, deps, "orgs-saved-write", SAVED_WRITES_PER_MINUTE);
  if ("response" in a) return a.response;
  const b = await readBody(req, 1_024);
  if ("response" in b) return b.response;
  const id = b.body.id;
  const visibility = b.body.visibility;
  if (typeof id !== "string" || !UUID_RE.test(id) || (visibility !== "org" && visibility !== "private")) return json({ error: "bad_request" }, 400);

  const memberships = await deps.store.memberships(a.user.id);
  const orgIds = memberships.map((m) => m.organizationId);
  const row = await deps.store.getVisible(id, a.user.id, orgIds);
  // Not visible to the caller reads exactly like missing: 404, never 403.
  if (!row) return json({ error: "not_found" }, 404);
  if (!canEdit(row, a.user.id, memberships)) return json({ error: "forbidden" }, 403);

  let patch: { visibility: "private" | "org"; organizationId: string | null };
  if (visibility === "org") {
    const active = a.session.activeOrganizationId;
    if (!active) return json({ error: "no_active_org" }, 409);
    // The pointer is only the default target: the caller must still be a current member.
    if (!orgIds.includes(active)) return json({ error: "not_org_member" }, 403);
    patch = { visibility: "org", organizationId: active };
  } else {
    patch = { visibility: "private", organizationId: null };
  }
  const updated = await deps.store.setVisibility(id, patch);
  if (updated === "conflict") return json({ error: "conflict" }, 409);
  if (!updated) return json({ error: "not_found" }, 404);
  await deps.audit({
    action: "share_changed",
    actorUserId: a.user.id,
    organizationId: patch.organizationId,
    target: `saved_item:${id}`,
    ...auditCtx(req, deps),
    meta: { visibility },
  });
  return json({ ok: true, item: view(updated, a.user.id, memberships) });
}
