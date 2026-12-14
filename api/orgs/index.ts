// Vercel function: /api/orgs — list, create, edit, delete organizations.
// Logic in server/orgs/handlers.ts. Switching the active org and accepting an
// invitation stay with Better Auth (/api/auth/organization/set-active, accept-invitation).
import { guarded } from "../../server/auth/account-http.js";
import { handleOrgsDelete, handleOrgsGet, handleOrgsPatch, handleOrgsPost } from "../../server/orgs/handlers.js";
import { realOrgsDeps } from "../../server/orgs/real-deps.js";

export const config = { maxDuration: 15 };

export async function GET(req: Request): Promise<Response> {
  return guarded(async () => handleOrgsGet(req, await realOrgsDeps()));
}
export async function POST(req: Request): Promise<Response> {
  return guarded(async () => handleOrgsPost(req, await realOrgsDeps()));
}
export async function PATCH(req: Request): Promise<Response> {
  return guarded(async () => handleOrgsPatch(req, await realOrgsDeps()));
}
export async function DELETE(req: Request): Promise<Response> {
  return guarded(async () => handleOrgsDelete(req, await realOrgsDeps()));
}
