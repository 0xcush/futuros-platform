// Vercel function: /api/orgs/saved — org-shared saved items and the share toggle
// (see server/orgs/saved-share.ts for why this lives here and not in /api/saved).
import { guarded } from "../../server/auth/account-http.js";
import { handleSavedShareGet, handleSavedSharePatch } from "../../server/orgs/saved-share.js";
import { realSavedShareDeps } from "../../server/orgs/real-deps.js";

export const config = { maxDuration: 15 };

export async function GET(req: Request): Promise<Response> {
  return guarded(async () => handleSavedShareGet(req, await realSavedShareDeps()));
}
export async function PATCH(req: Request): Promise<Response> {
  return guarded(async () => handleSavedSharePatch(req, await realSavedShareDeps()));
}
