// Better Auth `organization` plugin configured for Futuros. The single
// registration point (auth.ts calls this; nothing else configures organizations).
//
// Default roles map 1:1 onto owner/admin/member. Creation, edits,
// invites, removals and role changes are NOT served by the library's HTTP
// routes (auth-paths.ts) but by api/orgs/*, which own the rules and the audit
// rows. What stays with the library: set-active, the invitee's get/accept/reject
// and membership limits. Accepting an invitation is audited here.

import { organization } from "better-auth/plugins";
import type { AuditRecorder } from "./audit.js";

export const ORG_INVITATION_TTL_SEC = 7 * 24 * 60 * 60; // invitations expire after 7 days
export const ORG_PENDING_INVITES_MAX = 50; // at most 50 pending invitations per org
export const ORG_MEMBERSHIP_MAX = 200; // [ASSUMPTION] v1 ceiling per org

export function futurosOrganizationPlugin(deps: { audit: AuditRecorder }) {
  return organization({
    allowUserToCreateOrganization: true,
    creatorRole: "owner",
    membershipLimit: ORG_MEMBERSHIP_MAX,
    invitationExpiresIn: ORG_INVITATION_TTL_SEC,
    invitationLimit: ORG_PENDING_INVITES_MAX,
    // The library never sends invitation mail: createInvitation is disabled and
    // api/orgs/invitations sends it (awaited, audited). Reaching this means a
    // code path we did not wire; say so loudly instead of silently dropping mail.
    async sendInvitationEmail(data) {
      console.error("[auth] sendInvitationEmail called by the library; invitations are created by api/orgs/invitations", {
        invitationId: data.id,
      });
    },
    organizationHooks: {
      async afterAcceptInvitation({ invitation, member, user, organization: org }) {
        await deps.audit({
          action: "org_invite_accepted",
          actorUserId: user.id,
          organizationId: org.id,
          target: String(invitation.id),
          meta: { role: String(member.role ?? "member") },
        });
      },
    },
  });
}
