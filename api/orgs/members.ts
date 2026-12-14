// Vercel function: /api/orgs/members — list members, leave / remove / change role / transfer ownership.
import { guarded } from "../../server/auth/account-http.js";
import { handleMembersGet, handleMembersPost } from "../../server/orgs/handlers.js";
import { realOrgsDeps } from "../../server/orgs/real-deps.js";

export const config = { maxDuration: 15 };

export async function GET(req: Request): Promise<Response> {
  return guarded(async () => handleMembersGet(req, await realOrgsDeps()));
}
export async function POST(req: Request): Promise<Response> {
  return guarded(async () => handleMembersPost(req, await realOrgsDeps()));
}
