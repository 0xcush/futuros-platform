// Tests for the browser SSE client (streamChat). The server suite proves what
// the wire EMITS; these prove what the shipped client DISPATCHES — the seam
// where the last three user-visible chat bugs lived (ack-as-answer, cut-off
// answers, severed streams standing as complete). Streams are scripted as raw
// SSE bytes so chunk-boundary reassembly, the terminal-event sentinel, and
// abort classification run against the real parser, not a re-implementation.
// Run with `bun test`.

import { afterEach, expect, test } from "bun:test";
import { httpFailureEvent, streamChat, type ChatStreamHandlers, type ChatStreamInput } from "./chat-client";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

const enc = new TextEncoder();
/** Exactly the server's wire framing (handler.ts `sse()`): named event + JSON data. */
const sse = (event: string, data: unknown) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;

const INPUT: ChatStreamInput = { messages: [{ role: "user", content: "¿Cómo va Paraguay en educación?" }], lang: "es" };
const DONE = { usage: { input_tokens: 10, output_tokens: 20, cache_read_input_tokens: 0 } };

/** Ordered [handler, payload] log plus a full handler set writing into it, so a
 *  test can assert dispatch ORDER (not just occurrence) across all 12 callbacks. */
function recorder() {
  const log: Array<{ ev: string; data?: unknown }> = [];
  const h: ChatStreamHandlers = {
    onText: (d) => log.push({ ev: "text", data: d }),
    onTool: (name, detail, found) => log.push({ ev: "tool", data: { name, detail, found } }),
    onCitations: (items) => log.push({ ev: "citations", data: items }),
    onFollowups: (items) => log.push({ ev: "followups", data: items }),
    onVerify: (v) => log.push({ ev: "verify", data: v }),
    onProvider: (p) => log.push({ ev: "provider", data: p }),
    onResetText: () => log.push({ ev: "reset_text" }),
    onRevising: (v) => log.push({ ev: "revising", data: v }),
    onGap: (g) => log.push({ ev: "gap", data: g }),
    onError: (e) => log.push({ ev: "error", data: e }),
    onDone: (d) => log.push({ ev: "done", data: d }),
    onTruncated: () => log.push({ ev: "truncated" }),
  };
  return { log, h, names: () => log.map((e) => e.ev) };
}

/** Replace fetch with one that streams the given chunks (strings pre-encoded,
 *  Uint8Arrays passed through so a test can split mid-byte) and then closes. */
function fetchStreaming(chunks: Array<string | Uint8Array>) {
  globalThis.fetch = (async () =>
    new Response(
      new ReadableStream<Uint8Array>({
        start(c) {
          for (const ch of chunks) c.enqueue(typeof ch === "string" ? enc.encode(ch) : ch);
          c.close();
        },
      }),
    )) as unknown as typeof fetch;
}

test("dispatches wire order; citations arriving before text resolve before the first delta", async () => {
  const cites = [{ id: "wb-gini-pry", source: "World Bank", title: "Gini — Paraguay", url: "https://x", year: 2024 }];
  fetchStreaming([
    sse("provider", { id: "anthropic", sovereign: false, model: "m" }),
    sse("tool", { name: "get_parameter_data", detail: "PRY · educacion", found: "3 series" }),
    sse("citations", { items: cites }),
    sse("text", { d: "El Gini es " }),
    sse("text", { d: "43,5 [[cite:wb-gini-pry]]." }),
    sse("verify", { claims: 1, traceable: 1, sources: 1, unverified_ids: [], uncited_figures: 0, contradictions: 0 }),
    sse("followups", { items: ["¿Y la serie desde 2000?"] }),
    sse("done", DONE),
  ]);
  const r = recorder();
  await streamChat(INPUT, r.h);
  expect(r.names()).toEqual(["provider", "tool", "citations", "text", "text", "verify", "followups", "done"]);
  // Chips must be registered before the first [[cite:id]] token renders.
  expect(r.names().indexOf("citations")).toBeLessThan(r.names().indexOf("text"));
  expect(r.log.filter((e) => e.ev === "text").map((e) => e.data).join("")).toBe("El Gini es 43,5 [[cite:wb-gini-pry]].");
  expect(r.log.find((e) => e.ev === "citations")?.data).toEqual(cites);
  expect(r.names()).not.toContain("truncated");
});

test("reassembles events split across arbitrary chunk boundaries, including mid-multibyte", async () => {
  // 3-byte chunks guarantee splits inside "event:" prefixes, inside JSON, and
  // inside the 2-byte UTF-8 chars of "educación" — the decoder must carry the
  // partial code point across reads (stream: true) or deltas corrupt.
  const bytes = enc.encode(sse("text", { d: "La educación mejoró" }) + sse("text", { d: " según CEPAL" }) + sse("done", DONE));
  const chunks: Uint8Array[] = [];
  for (let i = 0; i < bytes.length; i += 3) chunks.push(bytes.slice(i, i + 3));
  const r = recorder();
  fetchStreaming(chunks);
  await streamChat(INPUT, r.h);
  expect(r.names()).toEqual(["text", "text", "done"]);
  expect(r.log.filter((e) => e.ev === "text").map((e) => e.data).join("")).toBe("La educación mejoró según CEPAL");
});

test("done with truncated:true fires onTruncated BEFORE onDone so the turn is never stamped complete", async () => {
  fetchStreaming([sse("text", { d: "Respuesta parcial" }), sse("done", { ...DONE, truncated: true })]);
  const r = recorder();
  await streamChat(INPUT, r.h);
  expect(r.names()).toEqual(["text", "truncated", "done"]);
});

test("EOF without a terminal event is a severed stream: onTruncated, never onError, partial kept", async () => {
  fetchStreaming([sse("text", { d: "Respuesta a medio camino" })]);
  const r = recorder();
  await streamChat(INPUT, r.h);
  expect(r.names()).toEqual(["text", "truncated"]);
  expect(r.names()).not.toContain("error");
  expect(r.names()).not.toContain("done");
});

test("a server error event is terminal: no truncated sentinel, no done", async () => {
  fetchStreaming([sse("text", { d: "parcial" }), sse("error", { code: "upstream", message: "http_500" })]);
  const r = recorder();
  await streamChat(INPUT, r.h);
  expect(r.names()).toEqual(["text", "error"]);
  expect(r.log.find((e) => e.ev === "error")?.data).toEqual({ code: "upstream", message: "http_500" });
});

// A non-ok status is classified by what it actually means. This used to report
// EVERY one of them as `upstream` — the code that means "the inference provider
// failed" — which is how a `403 chat_disabled` on every single turn read as
// intermittent model flakiness in `chat_fail`. See `httpFailureEvent`.
test("a non-ok HTTP response is classified by status, and carries it", async () => {
  globalThis.fetch = (async () => new Response("rate limited", { status: 429 })) as unknown as typeof fetch;
  const r = recorder();
  await streamChat(INPUT, r.h);
  expect(r.log).toEqual([
    { ev: "error", data: { code: "rate_limited", message: "http_429", status: 429 } },
  ]);
});

test("a disabled deployment (403) is reported as not_configured, never upstream", async () => {
  globalThis.fetch = (async () =>
    new Response(JSON.stringify({ error: "chat_disabled" }), {
      status: 403,
      headers: { "Content-Type": "application/json" },
    })) as unknown as typeof fetch;
  const r = recorder();
  await streamChat(INPUT, r.h);
  expect(r.log).toEqual([
    { ev: "error", data: { code: "not_configured", message: "http_403", status: 403 } },
  ]);
});

test("a 5xx keeps `upstream` and flags it retryable", async () => {
  globalThis.fetch = (async () => new Response("bad gateway", { status: 502 })) as unknown as typeof fetch;
  const r = recorder();
  await streamChat(INPUT, r.h);
  expect(r.log).toEqual([
    { ev: "error", data: { code: "upstream", message: "http_502", status: 502, reason: "unavailable" } },
  ]);
});

test("a pre-response abort (user pressed Detener before headers) dispatches nothing", async () => {
  globalThis.fetch = (async () => {
    throw new DOMException("The user aborted a request.", "AbortError");
  }) as unknown as typeof fetch;
  const r = recorder();
  await streamChat(INPUT, r.h);
  expect(r.log).toEqual([]);
});

test("a network failure before any response is an internal network_error", async () => {
  globalThis.fetch = (async () => {
    throw new TypeError("Failed to fetch");
  }) as unknown as typeof fetch;
  const r = recorder();
  await streamChat(INPUT, r.h);
  expect(r.log).toEqual([{ ev: "error", data: { code: "internal", message: "network_error" } }]);
});

test("a mid-stream abort is not an error and not a truncation — the store handles stop() itself", async () => {
  // Erroring a stream discards anything still queued, so the abort must land on
  // the SECOND pull — after the text chunk has actually been read — to model a
  // real reader.read() rejection mid-answer.
  let pulls = 0;
  globalThis.fetch = (async () =>
    new Response(
      new ReadableStream<Uint8Array>({
        pull(c) {
          pulls++;
          if (pulls === 1) c.enqueue(enc.encode(sse("text", { d: "antes del stop" })));
          else c.error(new DOMException("The user aborted a request.", "AbortError"));
        },
      }),
    )) as unknown as typeof fetch;
  const r = recorder();
  await streamChat(INPUT, r.h);
  expect(r.names()).toEqual(["text"]);
});

/** A stream that yields `chunks` and then DIES — `read()` rejects instead of
 *  reaching EOF. This is the other half of a severed connection: same event as
 *  the EOF sentinel, different transport-level shape. */
function fetchStreamThatDies(chunks: string[]) {
  let pulls = 0;
  globalThis.fetch = (async () =>
    new Response(
      new ReadableStream<Uint8Array>({
        pull(c) {
          if (pulls < chunks.length) c.enqueue(enc.encode(chunks[pulls++]));
          else c.error(new TypeError("network connection was lost"));
        },
      }),
    )) as unknown as typeof fetch;
}

// The residual this closes: a severed stream that THREW was the only cut-off
// answer the reader was never told was cut off. The EOF half flagged the
// partial "cut short"; this half rendered the same fragment under a generic
// error caveat, which reads as a whole answer with an unrelated warning.
test("a stream that dies mid-answer flags the partial truncated, not just errored", async () => {
  fetchStreamThatDies([sse("text", { d: "La mitad de la respuesta" })]);
  const r = recorder();
  await streamChat(INPUT, r.h);
  expect(r.names()).toEqual(["text", "truncated", "error"]);
  // Reader gets the honest "incomplete"; operator still gets the cause.
  expect(r.log.find((e) => e.ev === "error")?.data).toEqual({ code: "internal", message: "stream_error" });
});

test("a severed stream is disclosed the same way whether it EOFs or throws", async () => {
  fetchStreaming([sse("text", { d: "parcial" })]);
  const viaEof = recorder();
  await streamChat(INPUT, viaEof.h);
  fetchStreamThatDies([sse("text", { d: "parcial" })]);
  const viaThrow = recorder();
  await streamChat(INPUT, viaThrow.h);
  // The transport detail must not change what the reader is told.
  expect(viaThrow.names()).toContain("truncated");
  expect(viaEof.names()).toContain("truncated");
});

// The inverse over-report: once `done` arrived the turn SUCCEEDED, and a
// connection teardown afterwards must not stamp a completed answer with an
// error banner or mint a chat_fail for a turn that did not fail.
test("a teardown throw after a terminal done is not re-reported as a failure", async () => {
  fetchStreamThatDies([sse("text", { d: "Respuesta completa" }), sse("done", DONE)]);
  const r = recorder();
  await streamChat(INPUT, r.h);
  expect(r.names()).toEqual(["text", "done"]);
  expect(r.names()).not.toContain("error");
  expect(r.names()).not.toContain("truncated");
});

test("a teardown throw after a terminal error does not double-report", async () => {
  fetchStreamThatDies([sse("error", { code: "rate_limited", message: "slow down" })]);
  const r = recorder();
  await streamChat(INPUT, r.h);
  expect(r.names()).toEqual(["error"]);
});

test("reset_text and revising dispatch in order between deltas", async () => {
  fetchStreaming([
    sse("text", { d: "Voy a consultar los datos." }),
    sse("reset_text", {}),
    sse("text", { d: "Primer borrador." }),
    sse("revising", { unverified_ids: ["wb-falso"] }),
    sse("text", { d: "Respuesta corregida." }),
    sse("done", DONE),
  ]);
  const r = recorder();
  await streamChat(INPUT, r.h);
  expect(r.names()).toEqual(["text", "reset_text", "text", "revising", "text", "done"]);
  expect(r.log.find((e) => e.ev === "revising")?.data).toEqual({ unverified_ids: ["wb-falso"] });
});

test("malformed JSON, data-less blocks, comments and unknown events are skipped without killing the stream", async () => {
  fetchStreaming([
    "event: text\ndata: {broken json\n\n", // unparseable payload → dropped
    ": keepalive\n\n", // SSE comment → no data lines
    "event: text\n\n", // named event with no data → dropped
    sse("ping", { t: 1 }), // unknown event name → ignored
    sse("text", { d: "sobreviví" }),
    sse("done", DONE),
  ]);
  const r = recorder();
  await streamChat(INPUT, r.h);
  expect(r.names()).toEqual(["text", "done"]);
  expect(r.log.find((e) => e.ev === "text")?.data).toBe("sobreviví");
});

/* ── the two events the answer UI now depends on ───────── */

test("a gap event reaches the client before done, so the answer can link the backlog", async () => {
  const gap = { id: "gap-ecu-medio-ambiente-clima-1a2b3c4d", country: "ECU", pillar: "medio-ambiente-clima", empty: ["get_dataset:regulation"], persisted: true };
  fetchStreaming([
    sse("text", { d: "No tenemos ese dato." }),
    sse("gap", gap),
    sse("done", DONE),
  ]);
  const r = recorder();
  await streamChat(INPUT, r.h);
  expect(r.names()).toEqual(["text", "gap", "done"]);
  expect(r.log.find((e) => e.ev === "gap")?.data).toEqual(gap);
});

test("done carries mode + expandable through to the caller (explicit-brief wire)", async () => {
  fetchStreaming([sse("text", { d: "Brasil lidera." }), sse("done", { ...DONE, mode: "brief", expandable: true })]);
  const r = recorder();
  await streamChat(INPUT, r.h);
  expect(r.names()).toEqual(["text", "done"]);
  expect(r.log.find((e) => e.ev === "done")?.data).toMatchObject({ mode: "brief", expandable: true });
  // An expandable brief is by definition NOT truncated.
  expect(r.names()).not.toContain("truncated");
});

test("an unknown future event is ignored, never dispatched as something else", async () => {
  fetchStreaming([sse("text", { d: "x" }), sse("some_future_event", { a: 1 }), sse("done", DONE)]);
  const r = recorder();
  await streamChat(INPUT, r.h);
  expect(r.names()).toEqual(["text", "done"]);
});

/* ── httpFailureEvent: the transport-failure classifier ───────────────────
 *
 * A healthy turn is ALWAYS 200 + SSE — the handler encodes even its own
 * refusals (`rate_limited`, `bad_request`, `not_configured`) as SSE `error`
 * events on a 200, precisely so the client can tell them apart. So every status
 * reaching this function failed before the stream opened and never touched a
 * model; calling them all `upstream` was a misattribution, not a shorthand.
 *
 * The incident: with `CHAT_ENABLED` unset the endpoint answers
 * `403 chat_disabled` on EVERY turn, including the onboarding tour's seeded
 * question — the one beat that promises a live answer in front of a room. The
 * reader got provider-outage copy inviting a retry they could never win, and
 * `chat_fail code=upstream` hid an unset env lever behind apparent model
 * flakiness.
 */

test("operator-side statuses never blame the model", () => {
  // 401/403: this deployment refuses to serve chat. 404/405: the function is
  // not there, or a stale shell is calling a route that moved.
  for (const status of [401, 403, 404, 405]) {
    const e = httpFailureEvent(status);
    expect(e.code).toBe("not_configured");
    expect(e.code).not.toBe("upstream");
  }
});

test("only genuinely transient statuses are `upstream`, and only those advise retry", () => {
  for (const status of [408, 500, 502, 503, 504]) {
    const e = httpFailureEvent(status);
    expect(e.code).toBe("upstream");
    // `unavailable` is what selects the copy that offers a retry; the other
    // upstream reasons (auth, credits) deliberately do not.
    expect(e.reason).toBe("unavailable");
  }
});

test("a rejected request is the caller's problem, not the provider's", () => {
  for (const status of [400, 413, 422]) {
    expect(httpFailureEvent(status).code).toBe("bad_request");
  }
});

test("every classification carries its status, so one chat_fail is diagnosable", () => {
  for (const status of [401, 403, 404, 405, 408, 413, 429, 500, 503]) {
    const e = httpFailureEvent(status);
    expect(e.status).toBe(status);
    expect(e.message).toBe(`http_${status}`);
  }
});

// `errorMessage()` is the consumer that turns these codes into reader-facing
// copy. Pinning the join keeps the two from drifting: a code with no branch
// there degrades silently to the generic error, which is the failure this
// whole change is about.
test("each code this emits has dedicated copy in errorMessage", async () => {
  const { errorMessage, CHAT_STRINGS } = await import("@/components/chat/strings");
  const s = CHAT_STRINGS.es;
  const generic = errorMessage("something-unmapped", s);
  for (const status of [403, 429, 500]) {
    const e = httpFailureEvent(status);
    expect(errorMessage(e.code, s, e.reason)).not.toBe(generic);
  }
});
