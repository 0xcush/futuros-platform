// Tests for the MCP server handler, run against the REAL corpus (no network).
// Verifies the JSON-RPC surface (initialize / tools/list / tools/call), the
// corpus-only tool exposure, and notification handling. Run with `bun test`.

import { test, expect } from "bun:test";
import { FsDataSource } from "../chat/data-fs.js";
import type { DataSource } from "../chat/data.js";
import { handleMcpMessage, handleMcpBatch, MCP_TOOLS, MCP_PROTOCOL_VERSION, MAX_BATCH, MCP_FREE_ARM_ARGS } from "./handler.js";
import { POST as MCP_POST, corpusOrigin } from "../../api/mcp.js";

const data = new FsDataSource(`${import.meta.dir}/../../public/data`);
/* eslint-disable @typescript-eslint/no-explicit-any */

/** A DataSource whose every read throws — forces the underlying tool to throw so
 *  the -32603 per-message isolation path is exercised. */
const throwingData: DataSource = {
  readJson: async () => {
    throw new Error("boom: simulated corpus read failure");
  },
};

test("initialize advertises the tools capability + protocol version + server info", async () => {
  const r = (await handleMcpMessage({ jsonrpc: "2.0", id: 1, method: "initialize" }, data)) as any;
  expect(r.result.protocolVersion).toBe(MCP_PROTOCOL_VERSION);
  expect(r.result.capabilities.tools).toBeDefined();
  expect(r.result.serverInfo.name).toBe("futuros-corpus");
  expect(typeof r.result.instructions).toBe("string");
});

test("tools/list exposes the corpus tools and excludes the open-web tools", async () => {
  const r = (await handleMcpMessage({ jsonrpc: "2.0", id: 2, method: "tools/list" }, data)) as any;
  const names = r.result.tools.map((t: any) => t.name);
  expect(names).toContain("resolve_metric");
  expect(names).toContain("compute");
  expect(names).toContain("get_parameter_data");
  expect(names).not.toContain("web_search");
  expect(names).not.toContain("fetch_url");
  // The PAID, LLM-backed tool must never be exposed (would let external agents
  // spend Futuros' Perplexity budget). The allowlist excludes it by default.
  expect(names).not.toContain("perplexity_search");
  for (const t of r.result.tools) expect(t.inputSchema).toBeDefined(); // MCP uses inputSchema, not input_schema
  expect(MCP_TOOLS.length).toBe(r.result.tools.length);
});

test("tools/call resolve_metric returns cited corpus content (not an error)", async () => {
  const r = (await handleMcpMessage(
    { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "resolve_metric", arguments: { query: "bosques" } } },
    data,
  )) as any;
  expect(r.result.isError).toBeFalsy();
  const payload = JSON.parse(r.result.content[0].text);
  expect(payload.result.matches.length).toBeGreaterThan(0);
  expect(payload.result.matches[0].id).toBe("ag_lnd_frst_zs");
});

test("tools/call on an excluded or unknown tool is a JSON-RPC -32602 error", async () => {
  const blocked = (await handleMcpMessage(
    { jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "web_search", arguments: { query: "x" } } },
    data,
  )) as any;
  expect(blocked.error.code).toBe(-32602);
});

test("a notification (no id, notifications/*) yields no response", async () => {
  expect(await handleMcpMessage({ jsonrpc: "2.0", method: "notifications/initialized" }, data)).toBeNull();
});

test("an unknown method on a request is method-not-found (-32601)", async () => {
  const r = (await handleMcpMessage({ jsonrpc: "2.0", id: 5, method: "bogus/method" }, data)) as any;
  expect(r.error.code).toBe(-32601);
});

test("a non-object / malformed request carrying an id is -32600 (Invalid Request)", async () => {
  const bad = (await handleMcpMessage(42 as any, data)) as any;
  expect(bad.error.code).toBe(-32600);
  const badJsonrpc = (await handleMcpMessage({ id: 9, method: "ping" } as any, data)) as any;
  expect(badJsonrpc.error.code).toBe(-32600); // jsonrpc !== "2.0"
});

test("handleMcpBatch isolates a throwing tool: -32603 for it, siblings still returned", async () => {
  const responses = (await handleMcpBatch(
    [
      { jsonrpc: "2.0", id: "call", method: "tools/call", params: { name: "get_parameter_data", arguments: { parameter: "salud", country: "CRI" } } },
      { jsonrpc: "2.0", id: "pong", method: "ping" },
    ],
    throwingData, // makes the tool call throw; ping never touches data
  )) as any[];
  expect(responses.length).toBe(2);
  const call = responses.find((r) => r.id === "call");
  const pong = responses.find((r) => r.id === "pong");
  expect(call.error.code).toBe(-32603); // internal error, bound to that id
  expect(pong.result).toBeDefined(); // sibling not discarded
});

test("a batch larger than MAX_BATCH is rejected with a SINGLE -32600 (not an array)", async () => {
  process.env.MCP_ENABLED = "true";
  const oversized = Array.from({ length: MAX_BATCH + 5 }, (_, i) => ({ jsonrpc: "2.0", id: i, method: "ping" }));
  const res = await MCP_POST(
    new Request("https://example.test/api/mcp", {
      method: "POST",
      headers: { "content-type": "application/json", "x-real-ip": "203.0.113.7" },
      body: JSON.stringify(oversized),
    }),
  );
  expect(res.status).toBe(400);
  const payload = (await res.json()) as any;
  expect(Array.isArray(payload)).toBe(false); // one error object, not per-message
  expect(payload.error.code).toBe(-32600);
});

test("a request body over the size cap is rejected 413 before the rate limiter", async () => {
  process.env.MCP_ENABLED = "true";
  // ~300 KB body > the 256 KB cap → readJsonLimited throws BodyTooLargeError, which
  // POST maps to a -32700 / HTTP 413 WITHOUT parsing or charging the rate limiter.
  const huge = { jsonrpc: "2.0", id: 1, method: "ping", params: { pad: "x".repeat(300_000) } };
  const res = await MCP_POST(
    new Request("https://example.test/api/mcp", {
      method: "POST",
      headers: { "content-type": "application/json", "x-real-ip": "203.0.113.55" },
      body: JSON.stringify(huge),
    }),
  );
  expect(res.status).toBe(413);
  const payload = (await res.json()) as any;
  expect(payload.error.code).toBe(-32700);
});

test("POST with MCP_ENABLED unset → 403 fail-closed", async () => {
  delete process.env.MCP_ENABLED;
  const res = await MCP_POST(
    new Request("https://example.test/api/mcp", {
      method: "POST",
      headers: { "content-type": "application/json", "x-real-ip": "203.0.113.9" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }),
    }),
  );
  expect(res.status).toBe(403);
});

// --- Corpus-origin trust: spoofed Host headers must not steer the corpus fetch ---

// Env keys the origin tests must control: the platform deployment URLs decide the
// trusted origin, and the KV/Upstash keys are cleared so `rateLimit` takes the
// in-memory path (a configured store would route its REST call through the
// patched fetch below and pollute the captured-URL list).
const ORIGIN_ENV_KEYS = [
  "VERCEL_PROJECT_PRODUCTION_URL",
  "VERCEL_URL",
  "KV_REST_API_URL",
  "KV_REST_API_TOKEN",
  "UPSTASH_REDIS_REST_URL",
  "UPSTASH_REDIS_REST_TOKEN",
] as const;

/** Run `fn` with the origin-relevant env cleared and `env` applied, restoring the
 *  machine's real values afterwards so results never depend on the host env. */
async function withOriginEnv<T>(env: Record<string, string>, fn: () => T | Promise<T>): Promise<T> {
  const saved: Record<string, string | undefined> = {};
  for (const k of ORIGIN_ENV_KEYS) {
    saved[k] = process.env[k];
    delete process.env[k];
  }
  for (const [k, v] of Object.entries(env)) process.env[k] = v;
  try {
    return await fn();
  } finally {
    for (const k of ORIGIN_ENV_KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  }
}

test("corpus origin: platform deployment URL beats a spoofed x-forwarded-host / host", async () => {
  await withOriginEnv({ VERCEL_PROJECT_PRODUCTION_URL: "futuros.vercel.app" }, () => {
    const req = new Request("https://futuros.xyz/api/mcp", {
      method: "POST",
      headers: { "x-forwarded-host": "attacker.example", host: "attacker.example" },
    });
    expect(corpusOrigin(req)).toBe("https://futuros.vercel.app");
  });
});

test("corpus origin: off-platform (local dev) still falls back to the request host", async () => {
  // The Host request header itself is fetch-forbidden in some runtimes, so the
  // dev fallback is exercised via x-forwarded-host (what Vite's proxy sets).
  await withOriginEnv({}, () => {
    const req = new Request("http://localhost:5173/api/mcp", {
      method: "POST",
      headers: { "x-forwarded-host": "localhost:5173", "x-forwarded-proto": "http" },
    });
    expect(corpusOrigin(req)).toBe("http://localhost:5173");
  });
});

test("POST with a spoofed Host header never fetches corpus from the attacker host", async () => {
  process.env.MCP_ENABLED = "true";
  await withOriginEnv({ VERCEL_PROJECT_PRODUCTION_URL: "futuros.vercel.app" }, async () => {
    const fetched: string[] = [];
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (input: any) => {
      fetched.push(String(input instanceof Request ? input.url : input));
      return new Response("{}", { status: 404 }); // corpus miss is fine; only the origin matters
    }) as typeof fetch;
    try {
      const res = await MCP_POST(
        new Request("https://attacker.example/api/mcp", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-real-ip": "203.0.113.9",
            "x-forwarded-host": "attacker.example",
            host: "attacker.example",
          },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            method: "tools/call",
            params: { name: "get_parameter_data", arguments: { parameter: "salud", country: "CRI" } },
          }),
        }),
      );
      expect(res.status).toBe(200); // JSON-RPC response even when the corpus read misses
      expect(fetched.length).toBeGreaterThan(0); // the tool DID attempt corpus reads
      for (const url of fetched) {
        expect(url.startsWith("https://futuros.vercel.app/data/")).toBe(true);
        expect(url).not.toContain("attacker.example");
      }
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});

/* ── no allowlisted tool may spend money ──────────────────────────────── */

/** Record every Voyage request this endpoint would make. A recorded call IS the
 *  failure: /api/mcp is unauthenticated and advertised in robots.txt as "no key
 *  required", so any metered call reachable through it is billed to Futuros at
 *  whatever rate the caller chooses to hit it. */
function captureVoyage(): { calls: string[]; restore: () => void } {
  const calls: string[] = [];
  const realFetch = globalThis.fetch;
  const savedKey = process.env.VOYAGE_API_KEY;
  process.env.VOYAGE_API_KEY = "test-key"; // without a key the arms are dead anyway
  globalThis.fetch = (async (input: any, init: any) => {
    const url = String(typeof input === "string" ? input : input?.url ?? "");
    if (url.includes("voyageai.com")) {
      calls.push(url);
      return new Response("{}", { status: 500 });
    }
    return realFetch(input, init);
  }) as unknown as typeof fetch;
  return {
    calls,
    restore: () => {
      globalThis.fetch = realFetch;
      if (savedKey === undefined) delete process.env.VOYAGE_API_KEY;
      else process.env.VOYAGE_API_KEY = savedKey;
    },
  };
}

const callSearch = (args: Record<string, unknown>) =>
  handleMcpMessage({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "search_corpus", arguments: args } }, data);

test("search_corpus over MCP reaches neither Voyage embeddings nor Voyage rerank", async () => {
  const cap = captureVoyage();
  try {
    const r = (await callSearch({ query: "ministro educación" })) as any;
    expect(cap.calls).toEqual([]);
    // …and it is still a working tool, not a disabled one: BM25 over the live
    // index files answers the query with real corpus hits.
    const payload = JSON.parse(r.result.content[0].text);
    expect(payload.result.mode).toBe("bm25");
    expect(payload.result.hits.length).toBeGreaterThan(0);
  } finally {
    cap.restore();
  }
});

test("a client cannot unpin the free arm by sending keyword_only: false", async () => {
  // MCP_FREE_ARM_ARGS is spread AFTER the client's arguments precisely so this
  // negotiation attempt loses; without that ordering the guard is decorative.
  const cap = captureVoyage();
  try {
    const r = (await callSearch({ query: "ministro educación", keyword_only: false })) as any;
    expect(cap.calls).toEqual([]);
    expect(JSON.parse(r.result.content[0].text).result.mode).toBe("bm25");
    expect(MCP_FREE_ARM_ARGS.search_corpus.keyword_only).toBe(true);
  } finally {
    cap.restore();
  }
});

test("an over-long MCP query is answered without any metered call", async () => {
  // Belt and braces: the pin removes the spend, and the shared MAX_QUERY_CHARS
  // cap keeps a 20 KB query harmless for whichever arm a future change re-enables.
  const cap = captureVoyage();
  try {
    const r = (await callSearch({ query: "educación ".repeat(2000) })) as any;
    expect(cap.calls).toEqual([]);
    expect(r.result.isError).toBeFalsy();
  } finally {
    cap.restore();
  }
});
