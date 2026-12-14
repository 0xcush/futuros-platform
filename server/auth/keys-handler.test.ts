import { describe, expect, test } from "bun:test";
import { handleKeysDelete, handleKeysGet, handleKeysPost, type KeysDeps } from "./keys-handler.js";
import { API_KEY_MAX_ACTIVE_PER_USER, type ApiKeyRow, type ApiKeyStore, type KeyMinter } from "./api-keys.js";
import { ENV, get, harness, post, user } from "./testing/http.js";

function row(id: string, over: Partial<ApiKeyRow> = {}): ApiKeyRow {
  return { id, name: id, start: "ft_live_ab12", createdAt: new Date(0), expiresAt: null, lastRequest: null, enabled: true, ...over };
}

/** Store keyed by owner so cross-account scoping is observable. */
function fakes(initial: Record<string, ApiKeyRow[]> = {}) {
  const byOwner = new Map<string, ApiKeyRow[]>(Object.entries(initial));
  const minted: Array<{ userId: string; name: string; expiresInSeconds: number | null }> = [];
  const store: ApiKeyStore = {
    list: async (u) => [...(byOwner.get(u) ?? [])],
    revoke: async (u, id) => {
      const mine = byOwner.get(u) ?? [];
      const i = mine.findIndex((k) => k.id === id);
      if (i < 0) return false;
      mine.splice(i, 1);
      return true;
    },
    touch: async () => {},
    userDeleted: async () => false,
  };
  const minter: KeyMinter = {
    mint: async (input) => {
      minted.push(input);
      const r = row(`k_${minted.length}`, { name: input.name });
      byOwner.set(input.userId, [r, ...(byOwner.get(input.userId) ?? [])]);
      return { key: "ft_live_" + "f".repeat(48), row: r };
    },
  };
  return { store, minter, byOwner, minted };
}

function deps(h: ReturnType<typeof harness>, f: ReturnType<typeof fakes>): KeysDeps {
  return { ...h.deps, store: f.store, minter: f.minter };
}

describe("POST /api/keys", () => {
  test("creates a key for the session user, shows the plaintext once, audits after success", async () => {
    const h = harness();
    const f = fakes();
    const res = await handleKeysPost(post("/api/keys", { name: " CI ", expiresInDays: 90 }), deps(h, f));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.key).toMatch(/^ft_live_[0-9a-f]{48}$/);
    expect(f.minted).toEqual([{ userId: "u_1", name: "CI", expiresInSeconds: 90 * 86_400 }]);
    expect(h.audits.map((a) => [a.action, a.actorUserId, a.target])).toEqual([["api_key_created", "u_1", "k_1"]]);
    // a later list never returns the plaintext
    const list = await (await handleKeysGet(get("/api/keys"), deps(h, f))).json();
    expect(JSON.stringify(list)).not.toContain("ft_live_ffff");
    expect(list.keys).toHaveLength(1);
  });

  test("the per-user cap applies (the library's own create route is disabled, so this is the only way in)", async () => {
    const h = harness();
    const f = fakes({ u_1: Array.from({ length: API_KEY_MAX_ACTIVE_PER_USER }, (_, i) => row(`k${i}`)) });
    const res = await handleKeysPost(post("/api/keys", { name: "one more" }), deps(h, f));
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("too_many_keys");
    expect(f.minted).toHaveLength(0);
    expect(h.audits).toHaveLength(0);
  });

  test("disabled (revoked-by-delete) keys do not count towards the cap", async () => {
    const h = harness();
    const rows = Array.from({ length: API_KEY_MAX_ACTIVE_PER_USER }, (_, i) => row(`k${i}`, { enabled: false }));
    const res = await handleKeysPost(post("/api/keys", { name: "fresh" }), deps(h, fakes({ u_1: rows })));
    expect(res.status).toBe(201);
  });

  test("anonymous → 401; cross-origin → 403; bad body → 400; rate limited → 429; nothing minted", async () => {
    const f = fakes();
    const anon = harness(null);
    expect((await handleKeysPost(post("/api/keys", { name: "x" }), deps(anon, f))).status).toBe(401);
    const h = harness();
    expect((await handleKeysPost(post("/api/keys", { name: "x" }, { origin: "https://evil.example" }), deps(h, f))).status).toBe(403);
    expect((await handleKeysPost(post("/api/keys", { name: "" }), deps(h, f))).status).toBe(400);
    expect((await handleKeysPost(post("/api/keys", { name: "x", expiresInDays: 7 }), deps(h, f))).status).toBe(400);
    h.block("keys-write:");
    const limited = await handleKeysPost(post("/api/keys", { name: "x" }), deps(h, f));
    expect(limited.status).toBe(429);
    expect(limited.headers.get("retry-after")).toBe("33");
    expect(f.minted).toHaveLength(0);
  });

  test("writes are rate limited per user, per hour, fail-closed", async () => {
    const h = harness();
    await handleKeysPost(post("/api/keys", { name: "x" }), deps(h, fakes()));
    expect(h.limits[0]).toMatchObject({ key: "keys-write:u_1", max: 30, windowMs: 3_600_000, failClosed: true });
  });

  test("503 (and no key) when machine access is not configured", async () => {
    const h = harness();
    const d = { ...deps(h, fakes()), env: { ...ENV, AUTH_INTERNAL_SECRET: "" } };
    expect((await handleKeysPost(post("/api/keys", { name: "x" }), d)).status).toBe(503);
  });
});

describe("DELETE /api/keys", () => {
  test("revokes the caller's own key and audits it", async () => {
    const h = harness();
    const f = fakes({ u_1: [row("k_mine")] });
    const res = await handleKeysDelete(post("/api/keys", { keyId: "k_mine" }, {}, "DELETE"), deps(h, f));
    expect(res.status).toBe(200);
    expect(f.byOwner.get("u_1")).toHaveLength(0);
    expect(h.audits.map((a) => a.action)).toEqual(["api_key_revoked"]);
  });

  test("another account's key id is a 404 (not 403) and is left untouched, scoped by the SESSION user", async () => {
    const h = harness(user("u_attacker"));
    const f = fakes({ u_victim: [row("k_victim")] });
    const res = await handleKeysDelete(post("/api/keys", { keyId: "k_victim" }, {}, "DELETE"), deps(h, f));
    expect(res.status).toBe(404);
    expect(f.byOwner.get("u_victim")).toHaveLength(1);
    expect(h.audits).toHaveLength(0);
  });

  test("malformed id → 400", async () => {
    const res = await handleKeysDelete(post("/api/keys", { keyId: "../etc" }, {}, "DELETE"), deps(harness(), fakes()));
    expect(res.status).toBe(400);
  });
});

describe("GET /api/keys", () => {
  test("lists only the session user's enabled keys", async () => {
    const f = fakes({ u_1: [row("a"), row("b", { enabled: false })], u_2: [row("c")] });
    const res = await handleKeysGet(get("/api/keys"), deps(harness(), f));
    expect((await res.json()).keys.map((k: { id: string }) => k.id)).toEqual(["a"]);
  });
});
