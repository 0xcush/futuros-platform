import { ONE_PER_PERSON, TARGET_RE, parseCivicEdit, parseCivicWrite, publicCivicRow, summaryFromTally, votesFromTally, type PublicCivicRow } from "./civic.js";
import { authenticate, json, readWorkspaceBody, requireWrite, type WorkspaceDeps } from "./deps.js";
import { CIVIC_KINDS, type CivicKind, type CivicRow } from "./types.js";

const LIST_LIMIT = 500;
const VECTOR_LIMIT = 5_000;

function kindOf(raw: string | null): CivicKind | null {
  return raw && (CIVIC_KINDS as readonly string[]).includes(raw) ? (raw as CivicKind) : null;
}

/** Amendments with endorsement counts from ONE query over all their targets. */
async function withEndorsements(deps: WorkspaceDeps, rows: CivicRow[], meId: string): Promise<PublicCivicRow[]> {
  const endorsements = await deps.store.listCivicForTargets("vote", rows.map((r) => `amendment:${r.id}`));
  const byTarget = new Map<string, CivicRow[]>();
  for (const e of endorsements) {
    const list = byTarget.get(e.target_id) ?? [];
    list.push(e);
    byTarget.set(e.target_id, list);
  }
  return rows.map((r) => {
    const list = byTarget.get(`amendment:${r.id}`) ?? [];
    const mine = list.find((e) => e.user_id === meId);
    return { ...publicCivicRow(r, meId), endorsements: list.length, endorsed_by_me: !!mine, my_endorsement_id: mine?.id ?? null };
  });
}

export async function handleCivicGet(req: Request, deps: WorkspaceDeps): Promise<Response> {
  const a = await authenticate(req, deps);
  if ("response" in a) return a.response;
  const me = a.user.id;
  const q = new URL(req.url).searchParams;
  const kind = kindOf(q.get("kind"));
  if (!kind) return json({ error: "bad_request", reason: "unknown kind" }, 400);

  const summaryPrefix = q.get("summary");
  if (summaryPrefix !== null) {
    if (!/^(proposal|amendment|pilot|consenso):$/.test(summaryPrefix)) return json({ error: "bad_request", reason: "summary must be a namespace prefix" }, 400);
    return json({ ok: true, kind, summary: summaryFromTally(await deps.store.tallyCivic(kind, { prefix: summaryPrefix })) });
  }

  const target = q.get("target") ?? "";
  if (!TARGET_RE.test(target)) return json({ error: "bad_request", reason: "target must be <namespace>:<id>" }, 400);
  const mineRow = ONE_PER_PERSON.has(kind) ? await deps.store.findCivic(me, kind, target) : null;
  const mine = mineRow ? publicCivicRow(mineRow, me) : null;

  switch (kind) {
    case "vote":
      return json({ ok: true, kind, target, mine, counts: votesFromTally(await deps.store.tallyCivic("vote", { target })) });
    case "qvote": {
      const count = (await deps.store.tallyCivic("qvote", { target })).reduce((n, r) => n + r.n, 0);
      return json({ ok: true, kind, target, mine, count });
    }
    case "consensus": {
      const rows = await deps.store.listCivic("consensus", target, VECTOR_LIMIT);
      return json({ ok: true, kind, target, mine, vectors: rows.map((r) => String(r.payload.votes)) });
    }
    case "amendment": {
      const rows = await deps.store.listCivic("amendment", target, LIST_LIMIT);
      return json({ ok: true, kind, target, items: await withEndorsements(deps, rows, me) });
    }
    case "comment": {
      const rows = await deps.store.listCivic("comment", target, LIST_LIMIT);
      return json({ ok: true, kind, target, items: rows.map((r) => publicCivicRow(r, me)) });
    }
  }
}

export async function handleCivicPost(req: Request, deps: WorkspaceDeps): Promise<Response> {
  const a = await requireWrite(req, deps, "ws-civic", 60);
  if ("response" in a) return a.response;
  const body = await readWorkspaceBody(req, 16_000);
  if (body instanceof Response) return body;
  const v = parseCivicWrite(body, a.user);
  if (!v.ok) return json({ error: "bad_request", reason: v.reason }, 400);

  // An endorsement must point at a live amendment.
  if (v.kind === "vote" && v.target.startsWith("amendment:")) {
    const am = await deps.store.getCivic(v.target.slice("amendment:".length));
    if (!am || am.kind !== "amendment" || am.revoked_at) return json({ error: "not_found" }, 404);
  }

  if (ONE_PER_PERSON.has(v.kind)) {
    const update = async () => {
      const existing = await deps.store.findCivic(a.user.id, v.kind, v.target);
      if (!existing) return null;
      return deps.store.updateCivicPayload(existing.id, a.user.id, v.payload);
    };
    const updated = await update();
    if (updated) return json({ ok: true, item: publicCivicRow(updated, a.user.id) }, 200);
    const row = await deps.store.insertCivic({ user_id: a.user.id, kind: v.kind, target_id: v.target, payload: v.payload }, deps.now());
    if (row) return json({ ok: true, item: publicCivicRow(row, a.user.id) }, 201);
    // Lost a race with the same person's other tab: the winner is visible now.
    const winner = await update();
    return winner ? json({ ok: true, item: publicCivicRow(winner, a.user.id) }, 200) : json({ error: "conflict" }, 409);
  }

  const row = await deps.store.insertCivic({ user_id: a.user.id, kind: v.kind, target_id: v.target, payload: v.payload }, deps.now());
  return row ? json({ ok: true, item: publicCivicRow(row, a.user.id) }, 201) : json({ error: "conflict" }, 409);
}

export async function handleCivicPatch(req: Request, deps: WorkspaceDeps): Promise<Response> {
  const a = await requireWrite(req, deps, "ws-civic", 60);
  if ("response" in a) return a.response;
  const body = await readWorkspaceBody(req, 16_000);
  if (body instanceof Response) return body;
  const v = parseCivicEdit(body);
  if (!v.ok) return json({ error: "bad_request", reason: v.reason }, 400);
  const row = await deps.store.getCivic(v.id);
  if (!row || row.user_id !== a.user.id || row.revoked_at || (row.kind !== "amendment" && row.kind !== "comment")) return json({ error: "not_found" }, 404);
  const item = await deps.store.updateCivicPayload(row.id, a.user.id, { ...row.payload, text: v.text });
  return item ? json({ ok: true, item: publicCivicRow(item, a.user.id) }) : json({ error: "not_found" }, 404);
}

export async function handleCivicDelete(req: Request, deps: WorkspaceDeps): Promise<Response> {
  const a = await requireWrite(req, deps, "ws-civic", 60);
  if ("response" in a) return a.response;
  const id = new URL(req.url).searchParams.get("id") ?? "";
  const ok = id ? await deps.store.revokeCivic(id, a.user.id, deps.now()) : false;
  return ok ? json({ ok: true }) : json({ error: "not_found" }, 404);
}
