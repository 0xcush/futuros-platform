// Vercel function: /api/account/export — portability bundle.
//   POST (session + same-origin) -> emails signed 24 h links, one per part.
//   GET ?token=  -> that part as a JSON attachment; needs the signed-in session
//                   of the account the token was issued for AND the token.

import { guarded } from "../../server/account/deps.js";
import { handleExportGet, handleExportPost } from "../../server/account/export-handler.js";
import { realDeps } from "../../server/account/real-deps.js";

export const config = { maxDuration: 60 };

export async function GET(req: Request): Promise<Response> {
  return guarded(() => handleExportGet(req, realDeps()));
}

export async function POST(req: Request): Promise<Response> {
  return guarded(() => handleExportPost(req, realDeps()));
}
