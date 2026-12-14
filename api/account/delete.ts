// Vercel function: POST /api/account/delete — soft-delete the signed-in account
// after the user re-types their email. Purge is api/account-purge.ts.

import { guarded } from "../../server/account/deps.js";
import { handleDeletePost } from "../../server/account/delete-handler.js";
import { realDeps } from "../../server/account/real-deps.js";

export const config = { maxDuration: 15 };

export async function POST(req: Request): Promise<Response> {
  return guarded(() => handleDeletePost(req, realDeps()));
}
