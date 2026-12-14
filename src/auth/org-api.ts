// fetch wrappers for the account endpoints: organizations, invitations,
// sharing, API keys and embed tokens. Plain same-origin fetch on purpose: the
// Better Auth SDK stays out of the entry bundle (it is imported only by lazy
// chunks), and the org switcher in the header must be cheap. Errors carry the
// HTTP status and the server's error code (WorkspaceApiError, shared with
// workspace-api.ts) so pages can show the right sentence.

import { WorkspaceApiError } from "./workspace-api";
import { useAuthStore } from "./session-store";

export type OrgRole = "owner" | "admin" | "member";

export interface OrgSummary {
  id: string;
  name: string;
  slug: string;
  role: OrgRole;
  slug_locked: boolean;
}
export interface OrgMember {
  member_id: string;
  user_id: string;
  name: string;
  /** Null unless the caller is an admin or owner. */
  email: string | null;
  role: OrgRole;
}
export interface OrgInvitation {
  id: string;
  email: string;
  role: OrgRole;
  expires_at: string;
}
export interface OrgDetail {
  organization: { id: string; name: string; slug: string; slug_locked: boolean };
  my_role: OrgRole;
  members: OrgMember[];
  invitations: OrgInvitation[];
}
export interface SharedConversation {
  id: string;
  title: string;
  visibility: "private" | "org";
  organization_id: string | null;
  /** Null for a former member's row. */
  owner_user_id: string | null;
  mine: boolean;
}
export interface SharedSaved {
  id: string;
  kind: string;
  name: string;
  visibility: "private" | "org";
  organization_id: string | null;
  owner_user_id: string | null;
  mine: boolean;
}
export interface ApiKeyRow {
  id: string;
  name: string | null;
  start: string | null;
  created_at: string;
  expires_at: string | null;
  last_request: string | null;
  enabled: boolean;
}
export interface EmbedTokenRow {
  id: string;
  label: string;
  scope: string[];
  created_at: string;
  expires_at: string;
  revoked_at: string | null;
}

export async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    credentials: "same-origin",
    headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    let code = "http_error";
    try {
      code = String(((await res.json()) as { error?: string }).error ?? code);
    } catch {
      /* non-JSON error body */
    }
    throw new WorkspaceApiError(res.status, code);
  }
  return (await res.json()) as T;
}

export const orgApi = {
  list: () => call<{ organizations: OrgSummary[] }>("GET", "/api/orgs").then((r) => r.organizations),
  create: (name: string, slug: string) => call<{ organization: OrgSummary }>("POST", "/api/orgs", { name, slug }).then((r) => r.organization),
  update: (organizationId: string, patch: { name?: string; slug?: string }) => call<{ ok: true }>("PATCH", "/api/orgs", { organizationId, ...patch }),
  remove: (organizationId: string, confirm: string) => call<{ ok: true }>("DELETE", "/api/orgs", { organizationId, confirm }),
  detail: (organizationId: string) => call<OrgDetail & { ok: true }>("GET", `/api/orgs/members?organizationId=${encodeURIComponent(organizationId)}`),
  leave: (organizationId: string) => call<{ ok: true }>("POST", "/api/orgs/members", { organizationId, action: "leave" }),
  removeMember: (organizationId: string, userId: string) => call<{ ok: true }>("POST", "/api/orgs/members", { organizationId, action: "remove", userId }),
  setRole: (organizationId: string, userId: string, role: OrgRole) => call<{ ok: true }>("POST", "/api/orgs/members", { organizationId, action: "role", userId, role }),
  transfer: (organizationId: string, userId: string) => call<{ ok: true }>("POST", "/api/orgs/members", { organizationId, action: "transfer", userId }),
  invite: (organizationId: string, email: string, role: "member" | "admin") => call<{ ok: true }>("POST", "/api/orgs/invitations", { organizationId, email, role }),
  cancelInvite: (organizationId: string, invitationId: string) => call<{ ok: true }>("DELETE", "/api/orgs/invitations", { organizationId, invitationId }),
};

export interface MySavedItem {
  id: string;
  kind: string;
  name: string;
  visibility: "private" | "org";
}

export const sharingApi = {
  /** My own private saved items - candidates for sharing. */
  mySaved: () => call<{ items: MySavedItem[] }>("GET", "/api/saved").then((r) => r.items),
  /** Conversations visible to me: mine and the active scope's shared ones. */
  conversations: () => call<{ conversations: SharedConversation[] }>("GET", "/api/conversations?org=all&limit=200").then((r) => r.conversations),
  setConversation: (id: string, visibility: "private" | "org") => call<{ ok: true }>("PATCH", `/api/conversations/${encodeURIComponent(id)}`, { visibility }),
  /** Org-visible saved items of one organization (members only). */
  orgSaved: (organizationId: string) => call<{ items: SharedSaved[] }>("GET", `/api/orgs/saved?organizationId=${encodeURIComponent(organizationId)}`).then((r) => r.items),
  setSaved: (id: string, visibility: "private" | "org") => call<{ ok: true }>("PATCH", "/api/orgs/saved", { id, visibility }),
};

export const keysApi = {
  list: () => call<{ keys: ApiKeyRow[] }>("GET", "/api/keys").then((r) => r.keys),
  create: (name: string, expiresInDays?: number) =>
    call<ApiKeyRow & { key: string }>("POST", "/api/keys", { name, ...(expiresInDays ? { expiresInDays } : {}) }),
  revoke: (keyId: string) => call<{ ok: true }>("DELETE", "/api/keys", { keyId }),
};

export const embedTokensApi = {
  list: () => call<{ tokens: EmbedTokenRow[] }>("GET", "/api/embed-tokens").then((r) => r.tokens),
  create: (label: string, scope: string[], expiresInDays: number) =>
    call<EmbedTokenRow & { token: string }>("POST", "/api/embed-tokens", { label, scope, expiresInDays }),
  revoke: (id: string) => call<{ ok: true }>("DELETE", "/api/embed-tokens", { id }),
};

/* ── Better Auth routes that stay enabled (switching and the invitee's own actions) ── */

export interface InvitationView {
  id: string;
  organizationName: string;
  inviterEmail: string;
  role: string;
  status: string;
}

export const authOrgApi = {
  /** The session's active organization pointer. null = Personal. */
  setActive: (organizationId: string | null) => call<unknown>("POST", "/api/auth/organization/set-active", { organizationId }),
  getInvitation: (id: string) => call<InvitationView | null>("GET", `/api/auth/organization/get-invitation?id=${encodeURIComponent(id)}`),
  accept: (invitationId: string) =>
    call<{ member?: { organizationId?: string }; invitation?: { organizationId?: string } } | null>("POST", "/api/auth/organization/accept-invitation", { invitationId }),
  reject: (invitationId: string) => call<unknown>("POST", "/api/auth/organization/reject-invitation", { invitationId }),
};

/** Switch the active organization and re-read the session so every consumer
 *  (useActiveOrg, org-scoped queries) sees the new pointer. The reload happens
 *  AFTER the server accepted the change, never optimistically. */
export async function switchActiveOrg(organizationId: string | null): Promise<void> {
  await authOrgApi.setActive(organizationId);
  await useAuthStore.getState().load();
}
