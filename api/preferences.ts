// Vercel function: GET/POST /api/preferences — the signed-in user's
// user_preference rows. Named Web-fetch exports + .js
// imports, like every other api/*.ts. All logic lives in server/account.

import { guarded } from "../server/account/deps.js";
import { handlePreferencesGet, handlePreferencesPost } from "../server/account/preferences-handler.js";
import { realDeps } from "../server/account/real-deps.js";

export const config = { maxDuration: 10 };

export async function GET(req: Request): Promise<Response> {
  return guarded(() => handlePreferencesGet(req, realDeps()));
}

export async function POST(req: Request): Promise<Response> {
  return guarded(() => handlePreferencesPost(req, realDeps()));
}
