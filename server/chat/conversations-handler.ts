// conversations-handler.ts — the /api/conversations* router.
//
// One Web-standard function serves the three Vercel files under api/ AND the
// Vite dev plugin, so local and production behave identically. Authorization
// is decided here (actor from the session, scope predicates from
// persist.ts); the store decides nothing about who is asking except through
// `visibleTo` in the SQL implementation.

import { makeJson } from "../http/json.js";
import { isSameOriginBrowserChat } from "../access/auth.js";
import { BodyTooLargeError, readJsonLimited } from "../http/body-limit.js";
import { clientIp } from "../http/client-ip.js";
import { rateLimit } from "../http/rate-limit.js";
import {
  LIST_LIMIT_DEFAULT,
  LIST_LIMIT_MAX,
  PersistBadRequest,
  appendTurn,
  canEditConversation,
  cleanTitleInput,
  fallbackTitle,
  parseConversationsPath,
  parsePersistTurnPayload,
  toMessage,
  toSummary,
  type Actor,
  type ConversationRow,
  type ConversationStore,
  type ListScope,
} from "./persist.js";

/** Largest retry body a Deep Briefing answer can legitimately send (48k chars
 *  of text + 120 citations) with headroom; a hard ceiling otherwise. */
const MAX_BODY_BYTES = 256_000;
const RATE_MAX_PER_MINUTE = 120;

export interface ConversationsDeps {
  store: ConversationStore;
  actor: Actor | null;
  env?: Record<string, string | undefined>;
}

export const json = makeJson({
  "Content-Type": "application/json; charset=utf-8",
  // Private by definition: a shared cache would be a disclosure bug.
  "Cache-Control": "no-store",
});

const err = (code: string, status: number, extra?: Record<string, unknown>, headers?: Record<string, string>) =>
  json({ ok: false, error: code, ...(extra ?? {}) }, status, headers);

export async function handleConversations(req: Request, deps: ConversationsDeps): Promise<Response> {
  const method = req.method.toUpperCase();
  const rl = await rateLimit(`conversations:${clientIp(req)}`, { max: RATE_MAX_PER_MINUTE, windowMs: 60_000 });
  if (rl.limited) return err("rate_limited", 429, {}, { "Retry-After": String(rl.retryAfter) });

  const actor = deps.actor;
  if (!actor) return err("auth_required", 401, {}, { "WWW-Authenticate": "Bearer" });

  // CSRF: every mutation must look like a same-origin browser fetch (the
  // cookie is SameSite=Lax, but a top-level POST form would still carry it).
  if (method !== "GET" && !isSameOriginBrowserChat(req, deps.env ?? process.env)) return err("cross_origin", 403);

  const url = new URL(req.url);
  const path = parseConversationsPath(url);
  if (path.malformed) return err("bad_id", 400);

  try {
    if (!path.id) {
      if (method === "GET") return await list(url, actor, deps.store);
      if (method === "POST") return await create(req, actor, deps.store);
      return err("method_not_allowed", 405);
    }
    const row = await deps.store.getConversation(path.id, actor);
    if (!row) return err("not_found", 404);
    if (path.sub === "messages") {
      if (method !== "POST") return err("method_not_allowed", 405);
      return await messages(req, row, actor, deps.store);
    }
    if (method === "GET") return await get(row, actor, deps.store);
    if (method === "PATCH") return await patch(req, row, actor, deps.store);
    if (method === "DELETE") return await del(row, actor, deps.store);
    return err("method_not_allowed", 405);
  } catch (e) {
    if (e instanceof BodyTooLargeError) return err("body_too_large", 413);
    if (e instanceof PersistBadRequest) return err("bad_request", 400, { message: e.message });
    if (e instanceof SyntaxError) return err("bad_request", 400, { message: "invalid JSON" });
    console.error(`[chat] conversations ${method} failed: ${String((e as Error)?.message ?? e).slice(0, 200)}`);
    return err("internal", 500);
  }
}

async function list(url: URL, actor: Actor, store: ConversationStore): Promise<Response> {
  const scope: ListScope = url.searchParams.get("org") === "all" ? "all" : "personal";
  const q = (url.searchParams.get("q") ?? "").slice(0, 80);
  const limit = Math.min(Math.max(Number(url.searchParams.get("limit")) || LIST_LIMIT_DEFAULT, 1), LIST_LIMIT_MAX);
  const rows = await store.listConversations(actor, { scope, ...(q.trim() ? { q: q.trim() } : {}), limit });
  return json({ ok: true, conversations: rows.map((r) => toSummary(r, actor)) });
}

async function create(req: Request, actor: Actor, store: ConversationStore): Promise<Response> {
  const body = ((await readJsonLimited(req, MAX_BODY_BYTES)) ?? {}) as Record<string, unknown>;
  const turn = body.turn !== undefined && body.turn !== null ? parsePersistTurnPayload(body.turn) : null;
  const lang = turn?.lang ?? "es";

  // No-id retry path: the client never learned a conversationId (begin() timed
  // out) but the server may well have created the conversation — find it by
  // the generation_id before minting a duplicate.
  let row: ConversationRow | null = turn ? await store.findConversationByGeneration(actor.userId, turn.generation_id) : null;
  if (!row) {
    const title = cleanTitleInput(body.title) ?? fallbackTitle(turn?.user.content ?? "", lang);
    row = await store.createConversation({ ownerUserId: actor.userId, organizationId: null, title });
  }
  let appended: Awaited<ReturnType<typeof appendTurn>> | null = null;
  if (turn) appended = await appendTurn(store, row.id, turn);
  const fresh = (await store.getConversation(row.id, actor)) ?? row;
  return json(
    {
      ok: true,
      conversation: toSummary(fresh, actor),
      ...(appended ? { user_seq: appended.userSeq, assistant_seq: appended.assistantSeq, deduped: appended.deduped } : {}),
    },
    201,
  );
}

async function get(row: ConversationRow, actor: Actor, store: ConversationStore): Promise<Response> {
  const msgs = await store.listMessages(row.id);
  return json({ ok: true, conversation: toSummary(row, actor), messages: msgs.map(toMessage) });
}

async function patch(req: Request, row: ConversationRow, actor: Actor, store: ConversationStore): Promise<Response> {
  if (!canEditConversation(row, actor)) return err("forbidden", 403);
  const body = ((await readJsonLimited(req, 4_096)) ?? {}) as Record<string, unknown>;
  const changes: Parameters<ConversationStore["updateConversation"]>[1] = {};
  if (body.title !== undefined) {
    const title = cleanTitleInput(body.title);
    if (!title) throw new PersistBadRequest("title must be 1 to 60 characters");
    changes.title = title;
  }
  if (body.visibility !== undefined) {
    if (body.visibility === "org") {
      if (!actor.activeOrgId) return err("no_active_org", 409);
      // activeOrganizationId is only the default share target — the user must
      // still be a current member of that org (member row), never a stale pointer.
      if (!actor.orgIds.includes(actor.activeOrgId)) return err("not_org_member", 403);
      changes.visibility = "org";
      changes.organizationId = actor.activeOrgId;
    } else if (body.visibility === "private") {
      changes.visibility = "private";
      changes.organizationId = null;
    } else {
      throw new PersistBadRequest("visibility must be private or org");
    }
  }
  if (!Object.keys(changes).length) throw new PersistBadRequest("nothing to update");
  const updated = await store.updateConversation(row.id, changes);
  if (!updated) return err("not_found", 404);
  return json({ ok: true, conversation: toSummary(updated, actor) });
}

async function del(row: ConversationRow, actor: Actor, store: ConversationStore): Promise<Response> {
  if (!canEditConversation(row, actor)) return err("forbidden", 403);
  const ok = await store.softDeleteConversation(row.id);
  return ok ? json({ ok: true }) : err("not_found", 404);
}

async function messages(req: Request, row: ConversationRow, actor: Actor, store: ConversationStore): Promise<Response> {
  if (!canEditConversation(row, actor)) return err("forbidden", 403);
  const payload = parsePersistTurnPayload(await readJsonLimited(req, MAX_BODY_BYTES));
  const r = await appendTurn(store, row.id, payload);
  return json({ ok: true, user_seq: r.userSeq, assistant_seq: r.assistantSeq, deduped: r.deduped });
}