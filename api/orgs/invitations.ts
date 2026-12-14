// Vercel function: /api/orgs/invitations — invite by email, cancel a pending invitation.
import { guarded } from "../../server/auth/account-http.js";
import { handleInvitationsDelete, handleInvitationsPost } from "../../server/orgs/handlers.js";
import { realOrgsDeps } from "../../server/orgs/real-deps.js";

export const config = { maxDuration: 20 };

export async function POST(req: Request): Promise<Response> {
  return guarded(async () => handleInvitationsPost(req, await realOrgsDeps()));
}
export async function DELETE(req: Request): Promise<Response> {
  return guarded(async () => handleInvitationsDelete(req, await realOrgsDeps()));
}
