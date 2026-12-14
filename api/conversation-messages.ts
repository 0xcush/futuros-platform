// Vercel function: POST /api/conversations/:id/messages.
//
// Vercel file catch-alls only match ONE path segment, so nested
// `api/conversations/[id]/messages.ts` is unreliable. Production routes
// `/api/conversations/:id/messages` here via a vercel.json rewrite to
// `/api/conversation-messages?id=:id`. We lift `?id=` into the canonical
// path so the shared router sees `/messages`.

import { handleConversations, json } from "../server/chat/conversations-handler.js";
import { resolveActor } from "../server/chat/history-auth.js";
import { CONVERSATION_ID_RE } from "../server/chat/persist.js";
import { conversationStoreFromEnv } from "../server/chat/persist-db.js";

export const config = { maxDuration: 15 };

/** Build the canonical conversations URL the shared router expects. */
export function messagesRequestUrl(req: Request): URL | null {
  const url = new URL(req.url);
  const id = (url.searchParams.get("id") ?? "").trim();
  if (!CONVERSATION_ID_RE.test(id)) return null;
  return new URL(`/api/conversations/${id}/messages`, url.origin);
}

export async function POST(req: Request): Promise<Response> {
  const canonical = messagesRequestUrl(req);
  if (!canonical) return json({ ok: false, error: "bad_id" }, 400);
  const store = await conversationStoreFromEnv();
  if (!store) return json({ ok: false, error: "history_not_configured" }, 503);
  const actor = await resolveActor(req);
  const body = req.method === "GET" || req.method === "HEAD" ? undefined : await req.arrayBuffer();
  const forwarded = new Request(canonical, {
    method: "POST",
    headers: req.headers,
    ...(body !== undefined ? { body } : {}),
  });
  return handleConversations(forwarded, { store, actor });
}
