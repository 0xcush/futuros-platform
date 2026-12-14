// Vercel function: /api/keys — account API keys. Logic and tests in
// server/auth/keys-handler.ts; this file only wires the real stores.
import { guarded } from "../server/auth/account-http.js";
import { handleKeysDelete, handleKeysGet, handleKeysPost } from "../server/auth/keys-handler.js";
import { realKeysDeps } from "../server/auth/real-machine-deps.js";

export const config = { maxDuration: 15 };

export async function GET(req: Request): Promise<Response> {
  return guarded(async () => handleKeysGet(req, await realKeysDeps()));
}
export async function POST(req: Request): Promise<Response> {
  return guarded(async () => handleKeysPost(req, await realKeysDeps()));
}
export async function DELETE(req: Request): Promise<Response> {
  return guarded(async () => handleKeysDelete(req, await realKeysDeps()));
}
