import { afterEach, beforeEach, expect, test } from "bun:test";
import { resetDefaultLimiter } from "../http/rate-limit.js";
import { handleConversations } from "./conversations-handler.js";
import { MemoryConversationStore, appendTurn, type Actor } from "./persist.js";

const alice: Actor = {
  userId: "u_alice",
  orgIds: ["org_1"],
  memberships: [{ organizationId: "org_1", role: "member" }],
  activeOrgId: "org_1",
};
const bob: Actor = {
  userId: "u_bob",
  orgIds: ["org_1"],
  memberships: [{ organizationId: "org_1", role: "member" }],
  activeOrgId: "org_1",
};
const carol: Actor = { userId: "u_carol", orgIds: [], memberships: [], activeOrgId: null };
const orgAdmin: Actor = {
  userId: "u_admin",
  orgIds: ["org_1"],
  memberships: [{ organizationId: "org_1", role: "admin" }],
  activeOrgId: "org_1",
};

const prevTrust = process.env.TRUST_PROXY_HEADERS;
beforeEach(() => {
  resetDefaultLimiter();
  process.env.TRUST_PROXY_HEADERS = "1";
});
afterEach(() => {
  if (prevTrust === undefined) delete process.env.TRUST_PROXY_HEADERS;
  else process.env.TRUST_PROXY_HEADERS = prevTrust;
  resetDefaultLimiter();
});

let store: MemoryConversationStore;
beforeEach(() => {
  store = new MemoryConversationStore();
});

function call(actor: Actor | null, method: string, path: string, body?: unknown, extraHeaders: Record<string, string> = {}) {
  return handleConversations(
    new Request(`https://futuros.xyz${path}`, {
      method,
      headers: {
        "Content-Type": "application/json",
        "sec-fetch-site": "same-origin",
        "x-real-ip": "10.0.0.9",
        ...extraHeaders,
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    }),
    { store, actor, env: {} },
  );
}
const j = async (res: Response) => (await res.json()) as Record<string, any>;

test("no actor → 401 with WWW-Authenticate", async () => {
  const res = await call(null, "GET", "/api/conversations");
  expect(res.status).toBe(401);
  expect(res.headers.get("WWW-Authenticate")).toBe("Bearer");
  expect((await j(res)).error).toBe("auth_required");
});

test("mutations without a same-origin fetch signal → 403 cross_origin", async () => {
  const res = await handleConversations(
    new Request("https://futuros.xyz/api/conversations", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }),
    { store, actor: alice, env: {} },
  );
  expect(res.status).toBe(403);
  expect((await j(res)).error).toBe("cross_origin");
});

test("create → list (personal) → get → rename → delete → 404", async () => {
  const created = await j(await call(alice, "POST", "/api/conversations", { title: "  Mi   hilo  " }));
  expect(created.ok).toBe(true);
  expect(created.conversation.title).toBe("Mi hilo");
  expect(created.conversation.mine).toBe(true);
  const id = created.conversation.id as string;

  const list = await j(await call(alice, "GET", "/api/conversations?org=personal"));
  expect(list.conversations.map((c: { id: string }) => c.id)).toEqual([id]);

  const got = await j(await call(alice, "GET", `/api/conversations/${id}`));
  expect(got.conversation.id).toBe(id);
  expect(got.messages).toEqual([]);

  const renamed = await j(await call(alice, "PATCH", `/api/conversations/${id}`, { title: "Nuevo título" }));
  expect(renamed.conversation.title).toBe("Nuevo título");

  expect((await call(alice, "DELETE", `/api/conversations/${id}`)).status).toBe(200);
  expect((await call(alice, "GET", `/api/conversations/${id}`)).status).toBe(404);
  expect((await j(await call(alice, "GET", "/api/conversations"))).conversations).toEqual([]);
});

test("Vercel ?id= form is accepted for a single conversation", async () => {
  const { conversation } = await j(await call(alice, "POST", "/api/conversations", {}));
  expect((await call(alice, "GET", `/api/conversations?id=${conversation.id}`)).status).toBe(200);
});

test("create with a turn persists it; the same generation_id again appends to the SAME conversation", async () => {
  const turn = { generation_id: "gen_1", lang: "es", user: { content: "¿Cómo va Brasil?" }, assistant: { content: "Bien [[cite:wb-1]]", citations: [{ id: "wb-1", source: "WB", title: "T", url: "https://x" }] } };
  const a = await j(await call(alice, "POST", "/api/conversations", { turn }));
  expect(a.conversation.title).toBe("¿Cómo va Brasil?");
  expect(a.user_seq).toBe(1);
  expect(a.assistant_seq).toBe(2);
  const b = await j(await call(alice, "POST", "/api/conversations", { turn }));
  expect(b.conversation.id).toBe(a.conversation.id);
  expect(b.deduped).toEqual({ user: true, assistant: true });
  expect((await j(await call(alice, "GET", "/api/conversations"))).conversations.length).toBe(1);
});

test("POST …/messages twice with the same generation_id is idempotent", async () => {
  const { conversation } = await j(await call(alice, "POST", "/api/conversations", {}));
  const payload = { generation_id: "gen_7", user: { content: "q" }, assistant: { content: "a" } };
  const r1 = await j(await call(alice, "POST", `/api/conversations/${conversation.id}/messages`, payload));
  const r2 = await j(await call(alice, "POST", `/api/conversations/${conversation.id}/messages`, payload));
  expect(r1).toEqual({ ok: true, user_seq: 1, assistant_seq: 2, deduped: { user: false, assistant: false } });
  expect(r2).toEqual({ ok: true, user_seq: 1, assistant_seq: 2, deduped: { user: true, assistant: true } });
  const got = await j(await call(alice, "GET", `/api/conversations/${conversation.id}`));
  expect(got.messages.length).toBe(2);
  expect(got.messages[1].seq).toBe(2);
});

test("messages payload validation → 400 with the reason", async () => {
  const { conversation } = await j(await call(alice, "POST", "/api/conversations", {}));
  const res = await call(alice, "POST", `/api/conversations/${conversation.id}/messages`, { user: { content: "q" } });
  expect(res.status).toBe(400);
  expect((await j(res)).message).toMatch(/generation_id/);
});

test("another actor cannot read a private conversation (404) nor write to it (403 once shared); org admin can edit", async () => {
  const { conversation } = await j(await call(alice, "POST", "/api/conversations", { title: "privado" }));
  expect((await call(bob, "GET", `/api/conversations/${conversation.id}`)).status).toBe(404);
  expect((await call(bob, "PATCH", `/api/conversations/${conversation.id}`, { title: "x" })).status).toBe(404);
  await call(alice, "PATCH", `/api/conversations/${conversation.id}`, { visibility: "org" });
  expect((await call(bob, "GET", `/api/conversations/${conversation.id}`)).status).toBe(200);
  expect((await call(bob, "PATCH", `/api/conversations/${conversation.id}`, { title: "x" })).status).toBe(403);
  expect((await call(bob, "DELETE", `/api/conversations/${conversation.id}`)).status).toBe(403);
  expect((await call(bob, "POST", `/api/conversations/${conversation.id}/messages`, { generation_id: "g", user: { content: "q" } })).status).toBe(403);
  expect((await call(carol, "GET", `/api/conversations/${conversation.id}`)).status).toBe(404);
  const renamed = await j(await call(orgAdmin, "PATCH", `/api/conversations/${conversation.id}`, { title: "Admin rename" }));
  expect(renamed.conversation.title).toBe("Admin rename");
  expect((await call(orgAdmin, "DELETE", `/api/conversations/${conversation.id}`)).status).toBe(200);
});

test("stale activeOrgId without a member row cannot share; ex-member cannot read org-shared", async () => {
  const stale: Actor = {
    userId: "u_stale",
    orgIds: [],
    memberships: [],
    activeOrgId: "org_1",
  };
  const { conversation } = await j(await call(alice, "POST", "/api/conversations", { title: "share me" }));
  const res = await call(stale, "PATCH", `/api/conversations/${conversation.id}`, { visibility: "org" });
  // stale actor cannot even see alice's private row → 404 (not 403)
  expect(res.status).toBe(404);

  const mine = await j(await call(alice, "POST", "/api/conversations", { title: "org shared" }));
  await call(alice, "PATCH", `/api/conversations/${mine.conversation.id}`, { visibility: "org" });
  const ex: Actor = { userId: "u_ex", orgIds: [], memberships: [], activeOrgId: "org_1" };
  expect((await call(ex, "GET", `/api/conversations/${mine.conversation.id}`)).status).toBe(404);

  // Owner with a stale activeOrgId (no membership) cannot share to that org.
  const noMemberOwner: Actor = {
    userId: alice.userId,
    orgIds: [],
    memberships: [],
    activeOrgId: "org_1",
  };
  const priv = await j(await call(alice, "POST", "/api/conversations", { title: "keep private" }));
  const shareDenied = await call(noMemberOwner, "PATCH", `/api/conversations/${priv.conversation.id}`, { visibility: "org" });
  expect(shareDenied.status).toBe(403);
  expect((await j(shareDenied)).error).toBe("not_org_member");
});

test("PATCH visibility=org without an active org → 409 and no change; org sets organization_id; private clears it", async () => {
  const { conversation } = await j(await call(carol, "POST", "/api/conversations", {}));
  const res = await call(carol, "PATCH", `/api/conversations/${conversation.id}`, { visibility: "org" });
  expect(res.status).toBe(409);
  expect((await j(res)).error).toBe("no_active_org");
  expect((await j(await call(carol, "GET", `/api/conversations/${conversation.id}`))).conversation.visibility).toBe("private");

  const mine = await j(await call(alice, "POST", "/api/conversations", {}));
  const shared = await j(await call(alice, "PATCH", `/api/conversations/${mine.conversation.id}`, { visibility: "org" }));
  expect(shared.conversation.visibility).toBe("org");
  expect(shared.conversation.organization_id).toBe("org_1");
  const back = await j(await call(alice, "PATCH", `/api/conversations/${mine.conversation.id}`, { visibility: "private" }));
  expect(back.conversation.organization_id).toBeNull();
});

test("list scope: personal hides org-shared rows of others; all shows them with mine=false; q filters", async () => {
  const bobs = await j(await call(bob, "POST", "/api/conversations", { title: "Energía solar" }));
  await call(bob, "PATCH", `/api/conversations/${bobs.conversation.id}`, { visibility: "org" });
  await call(alice, "POST", "/api/conversations", { title: "Educación" });
  const personal = await j(await call(alice, "GET", "/api/conversations?org=personal"));
  expect(personal.conversations.map((c: { title: string }) => c.title)).toEqual(["Educación"]);
  const all = await j(await call(alice, "GET", "/api/conversations?org=all"));
  expect(all.conversations.length).toBe(2);
  expect(all.conversations.find((c: { title: string }) => c.title === "Energía solar").mine).toBe(false);
  const q = await j(await call(alice, "GET", "/api/conversations?org=all&q=energia"));
  expect(q.conversations.map((c: { title: string }) => c.title)).toEqual(["Energía solar"]);
});

test("malformed ids → 400; unsupported method → 405; oversized body → 413", async () => {
  expect((await call(alice, "GET", "/api/conversations/x%20y")).status).toBe(400);
  expect((await call(alice, "PUT", "/api/conversations")).status).toBe(405);
  const { conversation } = await j(await call(alice, "POST", "/api/conversations", {}));
  const huge = { generation_id: "g", user: { content: "x".repeat(300_000) } };
  expect((await call(alice, "POST", `/api/conversations/${conversation.id}/messages`, huge)).status).toBe(413);
});

test("per-IP rate limit → 429 with Retry-After", async () => {
  let last: Response | null = null;
  for (let i = 0; i < 121; i++) last = await call(alice, "GET", "/api/conversations", undefined, { "x-real-ip": "10.0.0.77" });
  expect(last!.status).toBe(429);
  expect(last!.headers.get("Retry-After")).toBeTruthy();
});

test("GET messages are ordered by seq and carry citations + meta", async () => {
  const { conversation } = await j(await call(alice, "POST", "/api/conversations", {}));
  await appendTurn(store, conversation.id, { generation_id: "g1", user: { content: "q1" }, assistant: { content: "a1", citations: [{ id: "c1", source: "s", title: "t", url: "https://x" }], meta: { status: "ok", provider: "openrouter" } } });
  await appendTurn(store, conversation.id, { generation_id: "g2", user: { content: "q2" }, assistant: { content: "a2" } });
  const got = await j(await call(alice, "GET", `/api/conversations/${conversation.id}`));
  expect(got.messages.map((m: { seq: number }) => m.seq)).toEqual([1, 2, 3, 4]);
  expect(got.messages[1].citations[0].id).toBe("c1");
  expect(got.messages[1].meta.provider).toBe("openrouter");
  expect(got.messages[1].generation_id).toBe("g1");
});