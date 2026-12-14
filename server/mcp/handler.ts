// Minimal, dependency-free MCP (Model Context Protocol) server over the Futuros
// corpus. It exposes the SAME read-only, deterministic, every-figure-cited tools
// the chat uses (resolve_metric, get_parameter_data, compare_countries, compute,
// get_regional_pulse, get_data_health, search_corpus, get_dataset, …) to ANY
// external agent — Claude, ChatGPT, Cursor — over JSON-RPC 2.0.
//
// Why: making Futuros "the governed LATAM-data tool other agents call" is the
// 2025-26 BI-frontier move (Snowflake/Databricks/ThoughtSpot/Looker all ship a
// managed MCP server), and it fits Futuros' sovereignty-first, open, citable
// posture — anyone's agent can query verifiable LATAM development data.
//
// Stateless: every message is self-contained (no session storage). The exposed
// surface is an ALLOWLIST of read-only corpus tools: none of them writes, and all
// but one cost nothing per call beyond reading baked JSON and computing
// deterministically. This is enforced by an allowlist, NOT a denylist:
// `CHAT_TOOLS` also contains open-web tools (web_search, fetch_url) and PAID,
// LLM-backed tools (perplexity_search) that must NEVER reach this endpoint —
// exposing them would turn it into an SSRF proxy and let external agents spend
// Futuros' Perplexity budget. Anything not on the allowlist is excluded by default,
// so a new non-corpus tool spread into CHAT_TOOLS can't silently leak here.
//
// THE ONE EXCEPTION, and where the real cost boundary now sits: `search_corpus`
// is a corpus tool but its default hybrid path is NOT free — it embeds the query
// and reranks the candidate pool through Voyage's metered API on Futuros' key.
// This endpoint is public, unauthenticated and advertised in robots.txt as "no
// key required", so that path is a paid-API amplification primitive: attacker-
// chosen text, billed to us, at the endpoint's full request rate. It is therefore
// forced onto its keyword-only (BM25) arm here — see the tools/call case below.
// The invariant to preserve: every tool reachable through this handler must cost
// nothing but static reads, and any tool with a metered path must be either
// excluded from ALLOWLIST or pinned to a free arm the client cannot unpin.

import type { DataSource } from "../chat/data.js";
import { CHAT_TOOLS, executeTool } from "../chat/tools.js";
import type { ChatLang } from "../chat/types.js";
import { MCP_EXTRA_TOOLS, executeMcpExtraTool, isMcpExtraTool } from "./tools.js";

export const MCP_PROTOCOL_VERSION = "2025-06-18";

/**
 * Resolve the response language for one tools/call. Read from the tool arguments so it travels
 * in the JSON-RPC envelope a client already controls, and fall back to Spanish — the corpus
 * source language — for every client that does not ask, which keeps existing callers unchanged.
 */
function mcpLang(args: Record<string, unknown>): ChatLang {
  const v = args.lang;
  return v === "en" || v === "pt" ? v : "es";
}

// Max JSON-RPC messages a single POST may carry. A batch over this is rejected
// with one -32600 (Invalid Request) BEFORE any tool runs, so a caller can't
// bundle thousands of tool executions into one request (or one rate-limit charge).
export const MAX_BATCH = 20;

// ALLOWLIST — the read-only, no-LLM corpus tools this server exposes. All are
// free static reads once here: `search_corpus` is the only one with a metered
// path, and MCP_FREE_ARM_ARGS below pins it to its free arm.
// (Inverted from the former web_search/fetch_url denylist: a denylist silently
// leaks any future non-corpus tool — e.g. the paid perplexity_search — added to
// CHAT_TOOLS. An allowlist fails closed.) Keep in sync with the corpus tool set
// in server/chat/tools*.ts; deliberately excludes web_search, fetch_url and
// perplexity_search. Before adding a tool here, check what it calls out to: a
// corpus-shaped name is not proof of a corpus-only cost profile.
const ALLOWLIST = new Set([
  "resolve_metric",
  "get_parameter_data",
  "compare_countries",
  "get_news",
  "get_regional_pulse",
  "find_pilots",
  "get_pilot",
  "get_data_health",
  "compute",
  "get_discoveries",
  "recommend_action",
  "search_corpus",
  "get_dataset",
]);

/**
 * Argument overrides that pin an allowlisted tool to its FREE arm on this
 * endpoint. Applied AFTER the client's own arguments in tools/call, so a caller
 * cannot unpin a tool by sending the flag itself (`keyword_only: false` loses to
 * the override) — the whole point is that the cost profile of /api/mcp is a
 * server-side decision, not a client-negotiable one.
 *
 * `search_corpus`: its default hybrid arm sends the query to Voyage's metered
 * embeddings API and the candidate pool to Voyage's metered rerank API (see
 * server/chat/search.ts). Pinned to the keyword/BM25 arm, which reads only baked
 * JSON. Nothing is lost functionally — BM25 ranks the LIVE index files, so it is
 * if anything fresher than the baked embeddings the semantic arm depends on.
 *
 * These flags are deliberately absent from every advertised inputSchema: they
 * are not a client-facing feature, and documenting them would invite callers to
 * try to negotiate them.
 */
export const MCP_FREE_ARM_ARGS: Record<string, Record<string, unknown>> = {
  search_corpus: { keyword_only: true },
};

/**
 * Advertise `lang` on every tool. Without it a client has no way to discover that a language
 * other than Spanish is even available — the parameter existing but being undocumented is only
 * marginally better than it not existing.
 */
function withLang(schema: unknown) {
  const s = (schema ?? {}) as { type?: string; properties?: Record<string, unknown> };
  if (s.type !== "object" || !s.properties || "lang" in s.properties) return schema;
  return {
    ...s,
    properties: {
      ...s.properties,
      lang: {
        type: "string",
        enum: ["es", "en", "pt"],
        description:
          "Response language for prose fields (narratives, pilot names, claims). Defaults to 'es', the corpus source language. Numbers, ids and citations are language-independent.",
      },
    },
  };
}

// The exposed surface: the allowlisted chat tools plus the MCP-only tools
// (server/mcp/tools.ts — full series panels and standalone citation resolution,
// which the chat deliberately lacks for token-budget reasons). Both paths are
// fail-closed: a chat tool must be named in ALLOWLIST, an MCP-only tool must be
// defined in MCP_EXTRA_TOOLS.
export const MCP_TOOLS = [...CHAT_TOOLS.filter((t) => ALLOWLIST.has(t.name)), ...MCP_EXTRA_TOOLS]
  .map((t) => ({ name: t.name, description: t.description, inputSchema: withLang(t.input_schema) }));

const TOOL_NAMES = new Set(MCP_TOOLS.map((t) => t.name));

interface JsonRpcMessage {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

const ok = (id: JsonRpcMessage["id"], result: unknown) => ({ jsonrpc: "2.0", id: id ?? null, result });
const fail = (id: JsonRpcMessage["id"], code: number, message: string) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

/** Best-effort id extraction for error binding — never throws, tolerates any shape. */
function extractId(msg: unknown): JsonRpcMessage["id"] | undefined {
  if (msg === null || typeof msg !== "object" || Array.isArray(msg)) return undefined;
  try {
    const id = (msg as JsonRpcMessage).id;
    return id;
  } catch {
    return undefined;
  }
}

const SERVER_INFO = { name: "futuros-corpus", version: "1.0.0", title: "Futuros — LATAM governed-data corpus" };
const INSTRUCTIONS =
  "Read-only access to the Futuros corpus: cited LATAM development indicators across 25 countries and 10 pillars, a 488-metric governed registry, bankable pilots, and regional pulse. Every figure carries a citation_id. Resolve a metric named in words with resolve_metric, then call get_parameter_data / compare_countries / compute. The compute tool runs deterministic, reproducible analytics (change, cagr, rank, gap_to_frontier, correlation, forecast, explain_change) cited to their exact input cells. If the corpus lacks a figure, the tools say so rather than inventing one.";

/** Handle one JSON-RPC message. Returns the response object, or null for a
 *  notification (no id, or a notifications/* method), which yields no reply.
 *  Malformed requests that carry an id are rejected with -32600 (Invalid Request)
 *  rather than silently dropped. May throw if an underlying tool throws — the
 *  caller (handleMcpBatch / api/mcp.ts) wraps that into a -32603 per message. */
export async function handleMcpMessage(msg: JsonRpcMessage, data: DataSource): Promise<object | null> {
  // Non-object payloads (number, string, null, array element) can carry no id;
  // per JSON-RPC they are Invalid Request.
  if (msg === null || typeof msg !== "object" || Array.isArray(msg)) {
    return fail(null, -32600, "invalid request: expected a JSON-RPC 2.0 object");
  }

  const { id, method, params, jsonrpc } = msg;
  const isNotification = id === undefined;

  // A request (id present) MUST be well-formed: jsonrpc "2.0" and a string method.
  // Notifications (no id) are allowed to pass through to the notification path.
  if (!isNotification && (jsonrpc !== "2.0" || typeof method !== "string")) {
    return fail(id, -32600, "invalid request: jsonrpc must be '2.0' and method a string");
  }

  switch (method) {
    case "initialize":
      return ok(id, {
        protocolVersion: MCP_PROTOCOL_VERSION,
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER_INFO,
        instructions: INSTRUCTIONS,
      });
    case "ping":
      return ok(id, {});
    case "tools/list":
      return ok(id, { tools: MCP_TOOLS });
    case "tools/call": {
      const name = typeof params?.name === "string" ? params.name : "";
      // The free-arm override is spread LAST so it always wins over whatever the
      // client sent: this endpoint is unauthenticated, so its callers must not be
      // able to opt themselves into a metered code path (see MCP_FREE_ARM_ARGS).
      const args = { ...((params?.arguments ?? {}) as Record<string, unknown>), ...(MCP_FREE_ARM_ARGS[name] ?? {}) };
      if (!TOOL_NAMES.has(name)) return fail(id, -32602, `unknown tool: ${name || "(none)"}`);
      // An MCP client had no way to ask for anything but Spanish: lang was hardcoded here and
      // declared in no input schema, so an English or Portuguese agent received Spanish
      // narratives, pilot names and claims with no wire-protocol slot to say otherwise.
      // Accept it per call, same guard as server/chat/handler.ts, defaulting to the source language.
      const outcome = isMcpExtraTool(name)
        ? await executeMcpExtraTool(name, args, data, mcpLang(args))
        : await executeTool(name, args, data, mcpLang(args));
      const text = JSON.stringify({ result: outcome.result, citations: outcome.citations });
      return ok(id, { content: [{ type: "text", text }], isError: !!outcome.isError });
    }
    default:
      // Notifications (no id) and any notifications/* method get no response.
      if (id === undefined || method?.startsWith("notifications/")) return null;
      return fail(id, -32601, `method not found: ${method ?? "(none)"}`);
  }
}

/** Process a batch (or singleton) of JSON-RPC messages with PER-MESSAGE isolation:
 *  a throw from one message's tool becomes a -32603 bound to that message's id and
 *  never discards its siblings' responses or collapses the whole request into a
 *  non-JSON-RPC 500. Notifications (and messages with no recoverable id) that throw
 *  yield no response, matching JSON-RPC's "notifications get no reply" rule.
 *  Returns the response objects to send (empty ⇒ notifications-only ⇒ 202). */
export async function handleMcpBatch(messages: unknown[], data: DataSource): Promise<object[]> {
  const responses: object[] = [];
  for (const m of messages) {
    try {
      const r = await handleMcpMessage(m as JsonRpcMessage, data);
      if (r) responses.push(r);
    } catch {
      const id = extractId(m);
      if (id !== undefined) responses.push(fail(id, -32603, "internal error"));
    }
  }
  return responses;
}
