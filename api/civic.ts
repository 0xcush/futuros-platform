// Vercel function: /api/civic — identified civic participation (votes,
// amendments, consensus answers, comments, question votes).

import { handleCivicDelete, handleCivicGet, handleCivicPatch, handleCivicPost } from "../server/account/civic-handler.js";
import { guarded } from "../server/account/deps.js";
import { realDeps } from "../server/account/real-deps.js";

export const config = { maxDuration: 10 };

export async function GET(req: Request): Promise<Response> {
  return guarded(() => handleCivicGet(req, realDeps()));
}
export async function POST(req: Request): Promise<Response> {
  return guarded(() => handleCivicPost(req, realDeps()));
}
export async function PATCH(req: Request): Promise<Response> {
  return guarded(() => handleCivicPatch(req, realDeps()));
}
export async function DELETE(req: Request): Promise<Response> {
  return guarded(() => handleCivicDelete(req, realDeps()));
}
