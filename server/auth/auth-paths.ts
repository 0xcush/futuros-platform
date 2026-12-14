// Better Auth HTTP endpoints that the account endpoints replace with their own handlers, so the
// rules those handlers enforce (key cap, owner-scoped revoke, last-owner
// protection, detach-on-leave, invite throttles and caps, audit rows) cannot be
// bypassed by calling the library route directly with a session cookie.
//
// `disabledPaths` is HTTP-only (better-auth/dist/api/index.mjs onRequest →
// 404): server-side `auth.api.*` calls from our own code are unaffected. Paths
// are relative to basePath (/api/auth). auth.test.ts proves each answers 404.
//
// Left enabled on purpose: /organization/set-active, /list, /get-full-organization,
// /get-invitation, /accept-invitation, /reject-invitation, /list-user-invitations
// (reads and the invitee's own actions; accept is audited by the plugin hook).

export const DISABLED_AUTH_PATHS = [
  // API keys: create is capped/audited in api/keys.ts; update/delete are not exposed.
  "/api-key/create",
  "/api-key/update",
  "/api-key/delete",
  // Organizations: every mutation goes through api/orgs/*.
  "/organization/create",
  "/organization/update",
  "/organization/delete",
  "/organization/leave",
  "/organization/remove-member",
  "/organization/update-member-role",
  "/organization/invite-member",
  "/organization/cancel-invitation",
  // Dynamic roles and teams are not part of v1 (roles are owner/admin/member).
  "/organization/create-role",
  "/organization/update-role",
  "/organization/delete-role",
  "/organization/create-team",
  "/organization/update-team",
  "/organization/remove-team",
  "/organization/add-team-member",
  "/organization/remove-team-member",
] as const;
