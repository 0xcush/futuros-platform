// Machine credentials end to end, hermetically: the REAL wall (authWall) calls
// the REAL machine verifier, whose fetch is wired straight into the REAL
// /api/machine-verify handler over in-memory stores. Only Postgres and Better
// Auth are faked. Run: bun test server/auth/machine-access.test.ts
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { authWall, __resetWallState, type FetchLike } from "./wall.js";
import {
  __resetMachineCache,
  credentialAllowedOn,
  extractMachineCredential,
  machineSurface,
  verifyMachineCredential,
  type MachineCredential,
} from "./machine-credentials.js";
import { handleMachineVerify, type MachineVerifyDeps } from "./machine-verify-handler.js";
import { hashEmbedToken, mintEmbedToken, type EmbedTokenRow } from "./embed-tokens.js";
import { AUTH_INTERNAL_HEADER } from "./internal-secret.js";
import type { ApiKeyVerifier, VerifyApiKeyResult } from "./api-keys.js";

const SECRET = "internal-secret-0123456789abcdef";
const ENV = {
  AUTH_INTERNAL_SECRET: SECRET,
  DATABASE_URL: "postgres://u:p@127.0.0.1:1/x",
  BETTER_AUTH_SECRET: "s".repeat(32),
  EMBED_TOKEN_PEPPER: "pepper-pepper-pepper-pepper-0001",
};
const ORIGIN = "https://futuros.xyz";
const GOOD = "ft_live_" + "a".repeat(48);
const REVOKED = "ft_live_" + "b".repeat(48);
const OTHER_USER_KEY = "ft_live_" + "c".repeat(48);

interface World {
  deps: MachineVerifyDeps;
  calls: Array<{ url: string; headers: Headers; body: unknown }>;
  fetchImpl: FetchLike;
  etAll: string;
  etStat: string;
  etRevoked: string;
  etDeletedOwner: string;
  touched: string[];
  setRevoked(token: string): void;
}

function world(): World {
  const touched: string[] = [];
  const keyTable: Record<string, VerifyApiKeyResult> = {
    [GOOD]: { valid: true, error: null, key: { id: "key_good", referenceId: "u_1", name: "ci" } },
    [OTHER_USER_KEY]: { valid: true, error: null, key: { id: "key_gone_owner", referenceId: "u_deleted", name: null } },
    [REVOKED]: { valid: false, error: { code: "KEY_NOT_FOUND" }, key: null },
  };
  const verifier: ApiKeyVerifier = { verify: async (k) => keyTable[k] ?? { valid: false, error: { code: "INVALID_API_KEY" }, key: null } };

  const rows: EmbedTokenRow[] = [];
  const mk = (scope: string[], over: Partial<EmbedTokenRow> = {}): string => {
    const token = mintEmbedToken();
    rows.push({
      id: crypto.randomUUID(),
      ownerUserId: "u_1",
      organizationId: null,
      tokenHash: hashEmbedToken(token, ENV),
      label: "t",
      scope,
      expiresAt: new Date(Date.now() + 86_400_000),
      revokedAt: null,
      createdAt: new Date(),
      ...over,
    });
    return token;
  };
  const etAll = mk(["/embed/stat", "/embed/chart", "/embed/board"]);
  const etStat = mk(["/embed/stat"]);
  const etRevoked = mk(["/embed/stat"], { revokedAt: new Date() });
  const etDeletedOwner = mk(["/embed/stat"], { ownerUserId: "u_deleted" });

  const deps: MachineVerifyDeps = {
    env: ENV,
    verifier,
    keys: {
      userDeleted: async (id) => id === "u_deleted",
      touch: async (id) => void touched.push(id),
    },
    embeds: {
      findByHash: async (h) => rows.find((r) => r.tokenHash === h) ?? null,
      userDeleted: async (id) => id === "u_deleted",
    },
    now: () => new Date(),
  };
  const calls: World["calls"] = [];
  const fetchImpl: FetchLike = async (url, init) => {
    const headers = new Headers(init?.headers as HeadersInit);
    calls.push({ url, headers, body: JSON.parse(String(init?.body ?? "{}")) });
    if (!url.endsWith("/api/machine-verify")) return new Response("null", { status: 401 });
    return handleMachineVerify(new Request(url, { method: init?.method, headers, body: init?.body ?? undefined }), deps);
  };
  return {
    deps,
    calls,
    fetchImpl,
    etAll,
    etStat,
    etRevoked,
    etDeletedOwner,
    touched,
    setRevoked(token) {
      const row = rows.find((r) => r.tokenHash === hashEmbedToken(token, ENV));
      if (row) row.revokedAt = new Date();
    },
  };
}

const xhr = (path: string, headers: Record<string, string> = {}) =>
  new Request(`${ORIGIN}${path}`, { headers: { "sec-fetch-mode": "cors", accept: "application/json", ...headers } });

beforeEach(() => {
  __resetWallState();
  __resetMachineCache();
});
afterEach(() => {
  delete process.env.VERCEL_PROJECT_PRODUCTION_URL;
});

describe("extraction reuses the credential extractor, in every documented spelling", () => {
  test("api keys", () => {
    const k = (h: Record<string, string>) => extractMachineCredential(new Request(`${ORIGIN}/api/v1/x`, { headers: h }));
    expect(k({ authorization: `Bearer ${GOOD}` })).toEqual({ kind: "api_key", value: GOOD });
    expect(k({ authorization: `bearer ${GOOD}  ` })).toEqual({ kind: "api_key", value: GOOD });
    expect(k({ "x-api-key": ` ${GOOD}` })).toEqual({ kind: "api_key", value: GOOD });
    expect(k({ authorization: "Bearer sk_other_123" })).toBeNull();
  });
  test("a minted embed token is accepted by B's extractor (?et= and X-Embed-Token)", () => {
    const t = mintEmbedToken();
    expect(extractMachineCredential(new Request(`${ORIGIN}/embed/stat?et=${t}`))).toEqual({ kind: "embed_token", value: t });
    expect(extractMachineCredential(new Request(`${ORIGIN}/data/x.json`, { headers: { "x-embed-token": t } }))?.kind).toBe("embed_token");
  });
});

describe("surfaces", () => {
  test("map the five machine surfaces and nothing else", () => {
    expect(machineSurface("/api/v1/index.json")).toBe("api_v1");
    expect(machineSurface("/data.json")).toBe("api_v1");
    expect(machineSurface("/api/mcp")).toBe("mcp");
    expect(machineSurface("/api/chat")).toBe("chat");
    expect(machineSurface("/embed/stat")).toBe("embed");
    expect(machineSurface("/data/metrics/registry.json")).toBe("data");
    for (const p of ["/atlas", "/api/keys", "/embedded", "/api/v10/x"]) expect(machineSurface(p)).toBeNull();
  });
  test("api keys on api_v1/mcp/chat only; embed tokens on embed/data only", () => {
    expect(credentialAllowedOn("api_key", "api_v1")).toBe(true);
    expect(credentialAllowedOn("api_key", "embed")).toBe(false);
    expect(credentialAllowedOn("api_key", "data")).toBe(false);
    expect(credentialAllowedOn("embed_token", "embed")).toBe(true);
    expect(credentialAllowedOn("embed_token", "data")).toBe(true);
    expect(credentialAllowedOn("embed_token", "mcp")).toBe(false);
  });
});

describe("the wall with a real verifier behind it", () => {
  test("/api/v1 with a valid ft_live_ key passes; without a credential → 401; revoked → 401", async () => {
    const w = world();
    const deps = { fetchImpl: w.fetchImpl };
    expect(await authWall(xhr("/api/v1/index.json", { authorization: `Bearer ${GOOD}` }), ENV, deps)).toBeUndefined();
    const none = await authWall(xhr("/api/v1/index.json"), ENV, deps);
    expect(none?.status).toBe(401);
    expect(none?.headers.get("www-authenticate")).toContain("Bearer");
    const revoked = await authWall(xhr("/api/v1/index.json", { "x-api-key": REVOKED }), ENV, deps);
    expect(revoked?.status).toBe(401);
    expect((await revoked!.json()).reason).toBe("invalid_credential");
  });

  test("a key whose owner was deleted is refused even though the key row verifies", async () => {
    const w = world();
    const r = await authWall(xhr("/api/v1/index.json", { authorization: `Bearer ${OTHER_USER_KEY}` }), ENV, { fetchImpl: w.fetchImpl });
    expect(r?.status).toBe(401);
  });

  test("/embed/board?et=<valid> passes; a stat-only token on /embed/board → 401; revoked / deleted owner → 401", async () => {
    const w = world();
    const deps = { fetchImpl: w.fetchImpl };
    const page = (path: string) => new Request(`${ORIGIN}${path}`, { headers: { accept: "text/html" } });
    expect(await authWall(page(`/embed/board?panels=x&et=${w.etAll}`), ENV, deps)).toBeUndefined();
    expect(await authWall(page(`/embed/stat?param=salud&et=${w.etStat}`), ENV, deps)).toBeUndefined();
    const scope = await authWall(page(`/embed/board?et=${w.etStat}`), ENV, deps);
    expect(scope?.status).toBe(401);
    expect(scope?.headers.get("content-type")).toContain("text/html");
    expect((await authWall(page(`/embed/stat?et=${w.etRevoked}`), ENV, deps))?.status).toBe(401);
    expect((await authWall(page(`/embed/stat?et=${w.etDeletedOwner}`), ENV, deps))?.status).toBe(401);
  });

  test("a board-only scope still renders its stat and chart children", async () => {
    const w = world();
    const only = await (async () => {
      // same token minting path as /api/embed-tokens, scope = board only
      const t = mintEmbedToken();
      (w.deps.embeds as unknown as { findByHash: (h: string) => Promise<EmbedTokenRow | null> }).findByHash = async (h) =>
        h === hashEmbedToken(t, ENV)
          ? { id: crypto.randomUUID(), ownerUserId: "u_1", organizationId: null, tokenHash: h, label: "b", scope: ["/embed/board"], expiresAt: new Date(Date.now() + 1e6), revokedAt: null, createdAt: new Date() }
          : null;
      return t;
    })();
    const deps = { fetchImpl: w.fetchImpl };
    for (const p of ["/embed/board", "/embed/stat", "/embed/chart"]) {
      expect(await authWall(new Request(`${ORIGIN}${p}?et=${only}`), ENV, deps)).toBeUndefined();
    }
  });

  test("embed data reads: only the files the views fetch, never the rest of /data", async () => {
    const w = world();
    const deps = { fetchImpl: w.fetchImpl };
    const get = (path: string, token = w.etStat) => new Request(`${ORIGIN}${path}`, { headers: { "x-embed-token": token } });
    expect(await authWall(get("/data/parameter-cache/salud__MEX.json"), ENV, deps)).toBeUndefined();
    expect(await authWall(get("/data/metrics/registry.json"), ENV, deps)).toBeUndefined();
    const before = w.calls.length;
    for (const p of ["/data/observations.csv", "/data/parameter-cache/index.json", "/data/geo/mex.json", "/data/metrics/other.json"]) {
      const r = await authWall(get(p), ENV, deps);
      expect(r?.status).toBe(401);
    }
    expect(w.calls.length).toBe(before); // refused statically, no verifier round trip
  });

  test("credentials are refused on the wrong surface without a lookup", async () => {
    const w = world();
    const deps = { fetchImpl: w.fetchImpl };
    expect((await authWall(xhr(`/api/v1/index.json?et=${w.etAll}`), ENV, deps))?.status).toBe(401);
    expect((await authWall(new Request(`${ORIGIN}/embed/stat`, { headers: { "x-api-key": GOOD } }), ENV, deps))?.status).toBe(401);
    expect(w.calls).toHaveLength(0);
  });

  test("no AUTH_INTERNAL_SECRET: every machine credential is a 503, nothing passes, nothing is fetched", async () => {
    const w = world();
    const noSecret = { ...ENV, AUTH_INTERNAL_SECRET: "" };
    const r = await authWall(xhr("/api/v1/index.json", { authorization: `Bearer ${GOOD}` }), noSecret, { fetchImpl: w.fetchImpl, log: () => {} });
    expect(r?.status).toBe(503);
    expect(r?.headers.get("retry-after")).toBe("30");
    expect(w.calls).toHaveLength(0);
  });
});

describe("verifyMachineCredential", () => {
  const req = (p: string) => new Request(`${ORIGIN}${p}`);
  const key: MachineCredential = { kind: "api_key", value: GOOD };

  test("calls /api/machine-verify on selfOrigin() (not the request Host) with the internal secret, not the scrape header", async () => {
    process.env.VERCEL_PROJECT_PRODUCTION_URL = "futuros.xyz";
    const w = world();
    const spoofed = new Request("https://evil.example/api/v1/index.json", { headers: { host: "evil.example" } });
    const v = await verifyMachineCredential(key, spoofed, ENV, { fetchImpl: w.fetchImpl, cache: new Map(), limiter: async () => ({ limited: false, retryAfter: 0 }) });
    expect(v).toEqual({ ok: true, userId: "u_1", keyId: "key_good" });
    expect(w.calls[0]!.url).toBe("https://futuros.xyz/api/machine-verify");
    expect(w.calls[0]!.headers.get(AUTH_INTERNAL_HEADER)).toBe(SECRET);
    expect(w.calls[0]!.headers.get("x-futuros-internal")).toBeNull();
    expect(w.calls[0]!.body).toEqual({ kind: "api_key", value: GOOD, path: "/api/v1/index.json" });
    expect(w.touched).toEqual(["key_good"]);
  });

  test("positive verdicts are cached 60 s; negatives never are; a revocation bites at expiry", async () => {
    const w = world();
    let t = 1_000_000;
    const deps = { fetchImpl: w.fetchImpl, now: () => t, cache: new Map(), origin: ORIGIN, limiter: async () => ({ limited: false, retryAfter: 0 }) };
    await verifyMachineCredential(key, req("/api/v1/a.json"), ENV, deps);
    await verifyMachineCredential(key, req("/api/v1/b.json"), ENV, deps);
    expect(w.calls).toHaveLength(1);
    t += 60_001;
    await verifyMachineCredential(key, req("/api/v1/b.json"), ENV, deps);
    expect(w.calls).toHaveLength(2);
    const bad: MachineCredential = { kind: "api_key", value: REVOKED };
    await verifyMachineCredential(bad, req("/api/v1/a.json"), ENV, deps);
    await verifyMachineCredential(bad, req("/api/v1/a.json"), ENV, deps);
    expect(w.calls).toHaveLength(4);
  });

  test("an embed revocation takes effect once the cached verdict expires", async () => {
    const w = world();
    let t = 5_000_000;
    const deps = { fetchImpl: w.fetchImpl, now: () => t, cache: new Map(), origin: ORIGIN };
    const et: MachineCredential = { kind: "embed_token", value: w.etAll };
    expect((await verifyMachineCredential(et, req("/embed/stat"), ENV, deps)).ok).toBe(true);
    w.setRevoked(w.etAll);
    expect((await verifyMachineCredential(et, req("/embed/stat"), ENV, deps)).ok).toBe(true); // still cached
    t += 60_001;
    const after = await verifyMachineCredential(et, req("/embed/stat"), ENV, deps);
    expect(after).toMatchObject({ ok: false, status: 401 });
  });

  test("the per-key ceiling is charged on EVERY request, cache hits included (default 600/min)", async () => {
    const w = world();
    const charged: Array<{ key: string; max: number; windowMs: number }> = [];
    const limiter = async (k: string, o: { max: number; windowMs: number }) => {
      charged.push({ key: k, max: o.max, windowMs: o.windowMs });
      return { limited: charged.length > 3, retryAfter: 42 };
    };
    const deps = { fetchImpl: w.fetchImpl, cache: new Map(), origin: ORIGIN, limiter };
    const results = [];
    for (let i = 0; i < 5; i++) results.push(await verifyMachineCredential(key, req("/api/v1/a.json"), ENV, deps));
    expect(w.calls).toHaveLength(1); // verified once ...
    expect(charged).toHaveLength(5); // ... charged five times
    expect(charged[0]).toEqual({ key: "apikey:key_good", max: 600, windowMs: 60_000 });
    expect(results[3]).toEqual({ ok: false, reason: "rate_limited", status: 429, retryAfter: 42 });
    const lever = await verifyMachineCredential(key, req("/api/v1/a.json"), { ...ENV, API_KEY_MAX_PER_MINUTE: "5" }, deps);
    expect(lever).toMatchObject({ ok: false });
    expect(charged.at(-1)!.max).toBe(5);
  });

  test("a limiter store outage is a 503, not a free pass", async () => {
    const w = world();
    const r = await verifyMachineCredential(key, req("/api/v1/a.json"), ENV, {
      fetchImpl: w.fetchImpl,
      cache: new Map(),
      origin: ORIGIN,
      limiter: async () => ({ limited: true, retryAfter: 5, unavailable: true }),
    });
    expect(r).toMatchObject({ ok: false, status: 503 });
  });

  test("verifier unreachable / non-200 / garbage → 503", async () => {
    const boom: FetchLike = async () => {
      throw new Error("ECONNRESET");
    };
    const non200: FetchLike = async () => new Response("x", { status: 500 });
    const garbage: FetchLike = async () => new Response("<html>", { status: 200 });
    for (const fetchImpl of [boom, non200, garbage]) {
      const r = await verifyMachineCredential(key, req("/api/v1/a.json"), ENV, { fetchImpl, cache: new Map(), origin: ORIGIN });
      expect(r).toMatchObject({ ok: false, status: 503 });
    }
  });
});
