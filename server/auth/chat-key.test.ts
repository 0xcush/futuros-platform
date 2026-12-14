// /api/chat with account API keys (kept in server/auth, apart from api/chat.test.ts): attribution, title, daily cap.
// runChat, the history store and the key backend are the chatDeps seams; no
// network, no database.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { MemoryConversationStore, type Actor } from "../chat/persist.js";
import { checkUserDailyCap } from "./chat-caps.js";
import { resetDefaultLimiter } from "../http/rate-limit.js";
import { POST, chatDeps } from "../../api/chat.js";

const KEY = "ft_live_" + "a".repeat(48);
const SAVED = { ...process.env };
const REAL = { ...chatDeps };
let store: MemoryConversationStore;
let runs: Array<{ persist: unknown }>;

beforeEach(() => {
  resetDefaultLimiter();
  for (const k of ["KV_REST_API_URL", "KV_REST_API_TOKEN", "UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN", "ACCESS_ENABLED", "DATABASE_URL", "DATABASE_URL_UNPOOLED", "BETTER_AUTH_SECRET", "AUTH_SECRET", "AUTH_WALL_DISABLED"]) delete process.env[k];
  process.env.CHAT_ENABLED = "true";
  process.env.OPENROUTER_API_KEY = "test-key";
  process.env.CHAT_USER_DAILY_MAX = "2";
  store = new MemoryConversationStore();
  runs = [];
  chatDeps.keyAuth = async () => ({
    verifier: {
      verify: async (k) =>
        k === KEY
          ? { valid: true, error: null, key: { id: "key_1", referenceId: "u_key_owner", name: null } }
          : { valid: false, error: { code: "KEY_NOT_FOUND" }, key: null },
    },
    store: { userDeleted: async () => false },
  });
  chatDeps.actorForUser = async (userId): Promise<Actor> => ({ userId, orgIds: [], memberships: [], activeOrgId: null });
  chatDeps.historyStore = async () => store;
  chatDeps.run = (async (_req: unknown, deps: { persist?: { begin(): Promise<unknown> } }) => {
    runs.push({ persist: deps.persist });
    await deps.persist?.begin();
    return new ReadableStream({ start: (c) => c.close() });
  }) as unknown as typeof chatDeps.run;
});
afterEach(() => {
  Object.assign(chatDeps, REAL);
  for (const k of Object.keys(process.env)) if (!(k in SAVED)) delete process.env[k];
  Object.assign(process.env, SAVED);
});

const turn = (headers: Record<string, string> = {}, extra: Record<string, unknown> = {}) =>
  POST(
    new Request("https://futuros.xyz/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.7", ...headers },
      body: JSON.stringify({ messages: [{ role: "user", content: "¿Cómo va la educación en Paraguay?" }], ...extra }),
    }),
  );
const owner: Actor = { userId: "u_key_owner", orgIds: [], memberships: [], activeOrgId: null };

test("an invalid / revoked key is a plain HTTP 401 (not an SSE event) and nothing runs", async () => {
  const r = await turn({ authorization: "Bearer ft_live_" + "0".repeat(48) });
  expect(r.status).toBe(401);
  expect(await r.json()).toEqual({ error: "invalid_api_key" });
  expect(runs).toHaveLength(0);
});

test("a key's turn is stored in the KEY OWNER's history, titled 'API' by default", async () => {
  const r = await turn({ authorization: `Bearer ${KEY}` });
  expect(r.status).toBe(200);
  expect(runs).toHaveLength(1);
  const mine = await store.listConversations(owner, { scope: "personal", limit: 10 });
  expect(mine).toHaveLength(1);
  expect(mine[0]).toMatchObject({ ownerUserId: "u_key_owner", title: "API", visibility: "private" });
});

test("the client may title the conversation with `title` (60 chars max)", async () => {
  await turn({ "x-api-key": KEY }, { title: "  Informe   Q4 de educación " });
  const [c] = await store.listConversations(owner, { scope: "personal", limit: 10 });
  expect(c!.title).toBe("Informe Q4 de educación");
});

test("the per-account daily cap (CHAT_USER_DAILY_MAX) stops the turn before anything runs; Retry-After is set", async () => {
  expect((await turn({ authorization: `Bearer ${KEY}` })).status).toBe(200);
  expect((await turn({ authorization: `Bearer ${KEY}` })).status).toBe(200);
  const third = await turn({ authorization: `Bearer ${KEY}` });
  expect(third.headers.get("retry-after")).not.toBeNull();
  expect(await third.text()).toContain("rate_limited");
  expect(runs).toHaveLength(2);
  // the cap is per ACCOUNT, not per key: another account is unaffected
  expect((await checkUserDailyCap("u_someone_else")).limited).toBe(false);
});

test("without a key and without a session the turn behaves exactly as before (no actor, nothing persisted)", async () => {
  const r = await turn();
  expect(r.status).toBe(200);
  expect(runs[0]!.persist).toBeUndefined();
  expect(await store.listConversations(owner, { scope: "personal", limit: 10 })).toHaveLength(0);
});
