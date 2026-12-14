// Vercel function: /api/saved — saved_item rows (watchlist, explore views,
// compare trays, portfolios) for the signed-in user.

import { guarded } from "../server/account/deps.js";
import { realDeps } from "../server/account/real-deps.js";
import { handleSavedDelete, handleSavedGet, handleSavedPost, handleSavedPut } from "../server/account/saved-handler.js";

export const config = { maxDuration: 10 };

export async function GET(req: Request): Promise<Response> {
  return guarded(() => handleSavedGet(req, realDeps()));
}
export async function POST(req: Request): Promise<Response> {
  return guarded(() => handleSavedPost(req, realDeps()));
}
export async function PUT(req: Request): Promise<Response> {
  return guarded(() => handleSavedPut(req, realDeps()));
}
export async function DELETE(req: Request): Promise<Response> {
  return guarded(() => handleSavedDelete(req, realDeps()));
}
