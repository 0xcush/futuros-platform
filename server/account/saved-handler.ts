import { authenticate, json, readWorkspaceBody, requireWrite, type WorkspaceDeps } from "./deps.js";
import { MAX_SAVED_PER_KIND, SINGLETON_KINDS, validateSavedInput, validateSavedPatch } from "./saved.js";
import { SAVED_KINDS, type SavedItemRow, type SavedKind } from "./types.js";

export async function handleSavedGet(req: Request, deps: WorkspaceDeps): Promise<Response> {
  const a = await authenticate(req, deps);
  if ("response" in a) return a.response;
  const kindRaw = new URL(req.url).searchParams.get("kind");
  let kind: SavedKind | undefined;
  if (kindRaw !== null) {
    if (!(SAVED_KINDS as readonly string[]).includes(kindRaw)) return json({ error: "bad_request", reason: `unknown kind: ${kindRaw}` }, 400);
    kind = kindRaw as SavedKind;
  }
  return json({ ok: true, items: await deps.store.listSaved(a.user.id, kind) });
}

async function findMatch(deps: WorkspaceDeps, userId: string, kind: SavedKind, name: string): Promise<SavedItemRow | undefined> {
  const existing = await deps.store.listSaved(userId, kind);
  return SINGLETON_KINDS.has(kind) ? existing[0] : existing.find((r) => r.name === name);
}

/** POST { kind, name?, payload, if_absent? }.
 *  Singleton kinds and same-named explore views / portfolios are upserts, so a
 *  retry never duplicates. `if_absent` (the one-time local migration) turns the
 *  upsert into insert-if-absent: an existing row is returned untouched, so a
 *  fresh device's empty or stale local state can never overwrite the account.
 *  A concurrent insert that loses to the partial unique index is re-read and
 *  answered as an update / idempotent success, never a 500. */
export async function handleSavedPost(req: Request, deps: WorkspaceDeps): Promise<Response> {
  const a = await requireWrite(req, deps, "ws-saved");
  if ("response" in a) return a.response;
  const body = await readWorkspaceBody(req);
  if (body instanceof Response) return body;
  const v = validateSavedInput(body);
  if (!v.ok) return json({ error: "bad_request", reason: v.reason }, 400);
  const ifAbsent = body.if_absent === true;

  const settle = async (match: SavedItemRow): Promise<Response> => {
    if (ifAbsent) return json({ ok: true, item: match, created: false }, 200);
    const item = await deps.store.updateSaved(a.user.id, match.id, { name: v.name, payload: v.payload }, deps.now());
    return item ? json({ ok: true, item, created: false }, 200) : json({ error: "conflict" }, 409);
  };

  const match = await findMatch(deps, a.user.id, v.kind, v.name);
  if (match) return settle(match);
  if ((await deps.store.countSaved(a.user.id, v.kind)) >= MAX_SAVED_PER_KIND) {
    return json({ error: "limit_reached", reason: `max ${MAX_SAVED_PER_KIND} ${v.kind}` }, 409);
  }
  const row = await deps.store.insertSaved({ owner_user_id: a.user.id, kind: v.kind, name: v.name, payload: v.payload }, deps.now());
  if (row) return json({ ok: true, item: row, created: true }, 201);
  // Lost a race with another insert: the winner is now visible.
  const winner = await findMatch(deps, a.user.id, v.kind, v.name);
  return winner ? settle(winner) : json({ error: "conflict" }, 409);
}

export async function handleSavedPut(req: Request, deps: WorkspaceDeps): Promise<Response> {
  const a = await requireWrite(req, deps, "ws-saved");
  if ("response" in a) return a.response;
  const body = await readWorkspaceBody(req);
  if (body instanceof Response) return body;
  const id = typeof body.id === "string" ? body.id : "";
  const row = id ? await deps.store.getSaved(a.user.id, id) : null;
  if (!row) return json({ error: "not_found" }, 404);
  const v = validateSavedPatch(row.kind, body);
  if (!v.ok) return json({ error: "bad_request", reason: v.reason }, 400);
  const item = await deps.store.updateSaved(a.user.id, row.id, v.patch, deps.now());
  return item ? json({ ok: true, item }) : json({ error: "conflict" }, 409);
}

export async function handleSavedDelete(req: Request, deps: WorkspaceDeps): Promise<Response> {
  const a = await requireWrite(req, deps, "ws-saved");
  if ("response" in a) return a.response;
  const id = new URL(req.url).searchParams.get("id") ?? "";
  const ok = id ? await deps.store.softDeleteSaved(a.user.id, id, deps.now()) : false;
  return ok ? json({ ok: true }) : json({ error: "not_found" }, 404);
}
