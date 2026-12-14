# Futuros MCP server

A dependency-free [Model Context Protocol](https://modelcontextprotocol.io) server
that exposes the Futuros corpus to any external AI agent (Claude, ChatGPT, Cursor,
…) as governed, every-figure-cited tools. It is the "be the governed LATAM-data
tool other agents call" surface — the same posture Snowflake/Databricks/ThoughtSpot/
Looker ship as managed MCP servers, here open and sovereignty-first.

- **Endpoint:** `POST https://<deployment>/api/mcp` (JSON-RPC 2.0, Streamable HTTP).
- **Transport:** stateless — every request is self-contained; no session storage.
- **Methods:** `initialize`, `ping`, `tools/list`, `tools/call`. `GET` returns 405
  (no server-initiated SSE stream); `OPTIONS` is CORS preflight.
- **Tools (allowlist):** the read-only corpus tools from `server/chat/tools.ts` —
  `resolve_metric` (NL → governed metric id), `get_parameter_data`,
  `compare_countries`, `get_regional_pulse`, `get_news`, `find_pilots`,
  `get_pilot`, `get_data_health`, `get_discoveries`, `recommend_action`,
  `get_dataset`, `search_corpus`, and `compute` (deterministic change / cagr /
  rank / gap_to_frontier / correlation / forecast / explain_change) — **plus two
  MCP-only tools** from `server/mcp/tools.ts`: `get_series` (the FULL year-by-year
  country-year panel for one indicator across 1–8 countries; the chat variant
  truncates to a 6-point `series_tail` for token-budget reasons) and
  `resolve_citations` (resolve stored `citation_id`s to full source records
  without leaving MCP for the file API). Exposure is an
  **allowlist**, not a denylist: any tool not on it is excluded by default. The
  open-web tools (`web_search`, `fetch_url`) and the **paid, LLM-backed**
  `perplexity_search` are therefore **never** exposed — the first two aren't Futuros
  data and would make the endpoint an SSRF proxy; the last would let external agents
  spend Futuros' Perplexity budget. A new non-corpus tool added to `CHAT_TOOLS`
  fails closed (absent) until explicitly allowlisted.
- **Guarantees:** read-only; no writes, no LLM; prepaid API key required (see /acceso) (this
  holds precisely *because* the surface is the corpus allowlist above). Every figure
  a tool returns carries its `citation_id`; if the corpus lacks a figure, the tool
  says so rather than inventing one.

## Limits & error codes

- **Rate limit:** 60 messages / 60 s per client IP (trusted `x-real-ip` / rightmost
  `x-forwarded-for` — never the forgeable leftmost). The limiter is charged **once
  per contained message**, so a batch of *N* costs *N* units and can't multiply a
  token's budget. Cross-instance via Upstash when `KV_REST_API_*` /
  `UPSTASH_REDIS_REST_*` is set, else a bounded in-memory limiter. Over-limit →
  HTTP 429 + `Retry-After`, body `{ error: { code: -32000 } }`.
- **Batch cap:** a JSON-RPC array may carry at most **`MAX_BATCH` (20)** messages. A
  larger array is rejected — before any tool runs — with a **single** `-32600`
  object (HTTP 400), not a per-message array.
- **Per-message isolation:** in a batch, a throw from one message's tool becomes a
  `-32603` (Internal error) bound to that message's `id`; sibling responses are
  still returned and the request never collapses into a non-JSON-RPC 500.
- **JSON-RPC error codes used:** `-32700` parse error (bad JSON) · `-32600` invalid
  request (empty body, oversized batch, malformed request carrying an id) · `-32601`
  method not found (and `GET`) · `-32602` invalid params / unknown-or-excluded tool ·
  `-32603` internal error (a tool threw) · `-32000` rate limit exceeded.

## CORS posture (source of truth for the CORS lane)

The MCP endpoint is **cross-origin by design** — external agents (Claude, Cursor,
ChatGPT) call it from other origins. `api/mcp.ts` sets, on every response including
the `OPTIONS` preflight:

- `Access-Control-Allow-Origin: *`
- `Access-Control-Allow-Methods: POST, OPTIONS`
- `Access-Control-Allow-Headers: Content-Type, Mcp-Session-Id, Mcp-Protocol-Version`

No credentials are used (`*` origin, no cookies), so wildcard is safe. This is the
one endpoint in the repo that is intentionally public cross-origin.

## Add to an MCP client

```jsonc
// claude_desktop_config.json / cursor mcp.json (HTTP transport)
{
  "mcpServers": {
    "futuros": { "url": "https://<deployment>/api/mcp" }
  }
}
```

## Quick check

```bash
curl -s https://<deployment>/api/mcp \
  -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' | jq '.result.tools[].name'
```

Implementation: `server/mcp/handler.ts` (JSON-RPC dispatch, reuses the chat tool
executors) + `server/mcp/tools.ts` (the MCP-only tools) + `api/mcp.ts` (the Vercel
function: CORS, rate limit, origin wiring).
