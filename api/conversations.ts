// Vercel function: /api/conversations — list + create.
// Named Web-standard exports only (a default export hangs on the Node runtime,
// see api/chat.ts). `.js` suffixes: native ESM under "type":"module".

import { handleConversations, json } from "../server/chat/conversations-handler.js";
import { resolveActor } from "../server/chat/history-auth.js";
import { conversationStoreFromEnv } from "../server/chat/persist-db.js";

export const config = { maxDuration: 15 };

async function dispatch(req: Request): Promise<Response> {
  const store = await conversationStoreFromEnv();
  if (!store) return json({ ok: false, error: "history_not_configured" }, 503);
  const actor = await resolveActor(req);
  return handleConversations(req, { store, actor });
}

export async function GET(req: Request): Promise<Response> {
  return dispatch(req);
}
export async function POST(req: Request): Promise<Response> {
  return dispatch(req);
}