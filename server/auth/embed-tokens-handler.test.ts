import { describe, expect, test } from "bun:test";
import {
  EmbedTokenConfigError,
  hashEmbedToken,
  isEmbedTokenShape,
  mintEmbedToken,
  parseCreateEmbedTokenBody,
  verifyEmbedToken,
  EMBED_MAX_ACTIVE_PER_USER,
  type EmbedTokenRow,
  type EmbedTokenStore,
} from "./embed-tokens.js";
import { EMBED_TOKEN_RE } from "./machine-credentials.js";
import {
  handleEmbedTokensDelete,
  handleEmbedTokensGet,
  handleEmbedTokensPost,
  publicToken,
  type EmbedTokenRepo,
  type EmbedTokensDeps,
} from "./embed-tokens-handler.js";
import { ENV, get, harness, post, user } from "./testing/http.js";

const NOW = Date.UTC(2026, 9, 22, 12);

function rowOf(plain: string, over: Partial<EmbedTokenRow> = {}): EmbedTokenRow {
  return {
    id: "00000000-0000-4000-8000-000000000001",
    ownerUserId: "u_1",
    organizationId: null,
    tokenHash: hashEmbedToken(plain, ENV),
    label: "Diario",
    scope: ["/embed/stat"],
    expiresAt: new Date(NOW + 86_400_000),
    revokedAt: null,
    createdAt: new Date(NOW - 1000),
    ...over,
  };
}

describe("token shape and hash", () => {
  test("minted tokens fit the credential extractor regex and our stricter shape; are unique", () => {
    const a = mintEmbedToken();
    expect(EMBED_TOKEN_RE.test(a)).toBe(true);
    expect(isEmbedTokenShape(a)).toBe(true);
    expect(a).not.toBe(mintEmbedToken());
    expect(isEmbedTokenShape("ft_live_" + "a".repeat(48))).toBe(false);
  });
  test("hash is peppered, deterministic, never the token; no pepper → config error", () => {
    const t = mintEmbedToken();
    expect(hashEmbedToken(t, ENV)).toBe(hashEmbedToken(t, ENV));
    expect(hashEmbedToken(t, ENV)).not.toBe(hashEmbedToken(t, { EMBED_TOKEN_PEPPER: "other" }));
    expect(hashEmbedToken(t, ENV)).not.toContain(t.slice(9, 30));
    expect(() => hashEmbedToken(t, {})).toThrow(EmbedTokenConfigError);
  });
});

describe("verifyEmbedToken", () => {
  const store = (rows: EmbedTokenRow[], deleted: string[] = []): EmbedTokenStore => ({
    findByHash: async (h) => rows.find((r) => r.tokenHash === h) ?? null,
    userDeleted: async (id) => deleted.includes(id),
  });
  test("valid token on an allowed route", async () => {
    const t = mintEmbedToken();
    expect(await verifyEmbedToken(t, "/embed/stat", store([rowOf(t)]), ENV, NOW)).toMatchObject({ ok: true, ownerUserId: "u_1" });
  });
  test("unknown, revoked, expired (the expiry instant counts as expired), out of scope, deleted owner", async () => {
    const t = mintEmbedToken();
    expect(await verifyEmbedToken(mintEmbedToken(), "/embed/stat", store([rowOf(t)]), ENV, NOW)).toEqual({ ok: false, reason: "unknown" });
    expect(await verifyEmbedToken(t, "/embed/stat", store([rowOf(t, { revokedAt: new Date(NOW - 1) })]), ENV, NOW)).toEqual({ ok: false, reason: "revoked" });
    expect(await verifyEmbedToken(t, "/embed/stat", store([rowOf(t, { expiresAt: new Date(NOW) })]), ENV, NOW)).toEqual({ ok: false, reason: "expired" });
    expect(await verifyEmbedToken(t, "/embed/board", store([rowOf(t)]), ENV, NOW)).toEqual({ ok: false, reason: "out_of_scope" });
    expect(await verifyEmbedToken(t, "/embed/stat", store([rowOf(t)], ["u_1"]), ENV, NOW)).toEqual({ ok: false, reason: "deleted_user" });
  });
  test("data files: only the allowlist, for any valid token", async () => {
    const t = mintEmbedToken();
    const s = store([rowOf(t)]);
    expect((await verifyEmbedToken(t, "/data/parameter-cache/salud__MEX.json", s, ENV, NOW)).ok).toBe(true);
    expect(await verifyEmbedToken(t, "/data/observations.csv", s, ENV, NOW)).toEqual({ ok: false, reason: "out_of_scope" });
  });
  test("wrong shape never reaches the store; no pepper throws for the caller to map to 503", async () => {
    let touched = false;
    const spy: EmbedTokenStore = { findByHash: async () => ((touched = true), null), userDeleted: async () => false };
    expect(await verifyEmbedToken("nope", "/embed/stat", spy, ENV, NOW)).toEqual({ ok: false, reason: "shape" });
    expect(touched).toBe(false);
    await expect(verifyEmbedToken(mintEmbedToken(), "/embed/stat", spy, {}, NOW)).rejects.toBeInstanceOf(EmbedTokenConfigError);
  });
});

describe("parseCreateEmbedTokenBody", () => {
  test("defaults: full scope, 365 days; caps at 730; label 1..60; unknown scope rejected", () => {
    const p = parseCreateEmbedTokenBody({ label: " Diario " }, NOW);
    expect(p?.label).toBe("Diario");
    expect(p?.scope).toEqual(["/embed/stat", "/embed/chart", "/embed/board"]);
    expect(p?.expiresAt.getTime()).toBe(NOW + 365 * 86_400_000);
    expect(parseCreateEmbedTokenBody({ label: "x", expiresInDays: 730 }, NOW)).not.toBeNull();
    for (const bad of [{ label: "x", expiresInDays: 731 }, { label: "x", expiresInDays: 0 }, { label: "" }, { label: "x", scope: ["/embed/evil"] }]) {
      expect(parseCreateEmbedTokenBody(bad, NOW)).toBeNull();
    }
  });
});

function repo(initial: EmbedTokenRow[] = []): EmbedTokenRepo & { rows: EmbedTokenRow[] } {
  const rows = [...initial];
  return {
    rows,
    listForUser: async (u) => rows.filter((r) => r.ownerUserId === u),
    insert: async (r) => {
      const row: EmbedTokenRow = { ...r, id: crypto.randomUUID(), organizationId: null, revokedAt: null, createdAt: new Date() };
      rows.push(row);
      return row;
    },
    revoke: async (id, owner) => {
      const r = rows.find((x) => x.id === id && x.ownerUserId === owner && !x.revokedAt);
      if (!r) return false;
      r.revokedAt = new Date();
      return true;
    },
  };
}
const withRepo = (h: ReturnType<typeof harness>, r: EmbedTokenRepo): EmbedTokensDeps => ({ ...h.deps, repo: r });

describe("/api/embed-tokens handlers", () => {
  test("POST creates, shows the token once, stores only the hash, audits", async () => {
    const h = harness();
    const r = repo();
    const res = await handleEmbedTokensPost(post("/api/embed-tokens", { label: "Diario", scope: ["/embed/stat"] }), withRepo(h, r));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(isEmbedTokenShape(body.token)).toBe(true);
    expect(r.rows[0]!.tokenHash).toBe(hashEmbedToken(body.token, ENV));
    expect(JSON.stringify(r.rows[0])).not.toContain(body.token);
    expect(h.audits.map((a) => a.action)).toEqual(["embed_token_created"]);
    const list = await (await handleEmbedTokensGet(get("/api/embed-tokens"), withRepo(h, r))).json();
    expect(JSON.stringify(list)).not.toContain(body.token);
    expect(JSON.stringify(list)).not.toContain("token_hash");
  });

  test("publicToken never exposes the hash", () => {
    const t = mintEmbedToken();
    expect(JSON.stringify(publicToken(rowOf(t)))).not.toContain(hashEmbedToken(t, ENV));
  });

  test("503 + audit row when the pepper is unset; nothing minted", async () => {
    const h = harness();
    const r = repo();
    const d = { ...withRepo(h, r), env: { ...ENV, EMBED_TOKEN_PEPPER: "" } };
    expect((await handleEmbedTokensPost(post("/api/embed-tokens", { label: "x" }), d)).status).toBe(503);
    expect(r.rows).toHaveLength(0);
    expect(h.audits.map((a) => a.action)).toEqual(["machine_access_unavailable"]);
  });

  test("cap, anonymous, cross-origin, rate limit", async () => {
    const full = repo(Array.from({ length: EMBED_MAX_ACTIVE_PER_USER }, (_, i) => rowOf(mintEmbedToken(), { id: crypto.randomUUID(), label: `t${i}`, createdAt: new Date(NOW - i) })));
    // expiresAt in rowOf is NOW+1d; the handler's clock is 2026-10-22T12:00Z == NOW
    expect((await handleEmbedTokensPost(post("/api/embed-tokens", { label: "x" }), withRepo(harness(), full))).status).toBe(409);
    expect((await handleEmbedTokensPost(post("/api/embed-tokens", { label: "x" }), withRepo(harness(null), repo()))).status).toBe(401);
    expect((await handleEmbedTokensPost(post("/api/embed-tokens", { label: "x" }, { origin: "https://evil.example" }), withRepo(harness(), repo()))).status).toBe(403);
    const h = harness();
    h.block("embed-write:");
    expect((await handleEmbedTokensPost(post("/api/embed-tokens", { label: "x" }), withRepo(h, repo()))).status).toBe(429);
  });

  test("DELETE revokes the caller's own token; someone else's id is a 404 and stays valid", async () => {
    const mine = rowOf(mintEmbedToken(), { id: "00000000-0000-4000-8000-0000000000aa" });
    const theirs = rowOf(mintEmbedToken(), { id: "00000000-0000-4000-8000-0000000000bb", ownerUserId: "u_victim" });
    const r = repo([mine, theirs]);
    const h = harness(user("u_1"));
    expect((await handleEmbedTokensDelete(post("/api/embed-tokens", { id: theirs.id }, {}, "DELETE"), withRepo(h, r))).status).toBe(404);
    expect(theirs.revokedAt).toBeNull();
    expect((await handleEmbedTokensDelete(post("/api/embed-tokens", { id: mine.id }, {}, "DELETE"), withRepo(h, r))).status).toBe(200);
    expect(mine.revokedAt).not.toBeNull();
    expect(h.audits.map((a) => a.action)).toEqual(["embed_token_revoked"]);
    expect((await handleEmbedTokensDelete(post("/api/embed-tokens", { id: "not-a-uuid" }, {}, "DELETE"), withRepo(h, r))).status).toBe(400);
  });
});
