// Vercel function: /api/embed-tokens — embed tokens. Logic and tests
// in server/auth/embed-tokens-handler.ts; this file only wires the real store.
import { guarded } from "../server/auth/account-http.js";
import { handleEmbedTokensDelete, handleEmbedTokensGet, handleEmbedTokensPost } from "../server/auth/embed-tokens-handler.js";
import { realEmbedTokensDeps } from "../server/auth/real-machine-deps.js";

export const config = { maxDuration: 15 };

export async function GET(req: Request): Promise<Response> {
  return guarded(async () => handleEmbedTokensGet(req, await realEmbedTokensDeps()));
}
export async function POST(req: Request): Promise<Response> {
  return guarded(async () => handleEmbedTokensPost(req, await realEmbedTokensDeps()));
}
export async function DELETE(req: Request): Promise<Response> {
  return guarded(async () => handleEmbedTokensDelete(req, await realEmbedTokensDeps()));
}
