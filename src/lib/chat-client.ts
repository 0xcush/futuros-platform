// Browser SSE client for POST /api/chat. EventSource only does GET, so we
// stream the fetch body and parse the SSE wire format (named events + JSON
// data) by hand. Type-only import from the server keeps the contract in sync
// without pulling any server code into the bundle.

import { analyticsIdentityHeaders } from "./analytics";
import type {
  ChatCitation,
  ChatLang,
  ChatMode,
  ChatPageContext,
  ChatRequestMessage,
  SseDoneEvent,
  SseErrorEvent,
  SseGapEvent,
  SsePersistedEvent,
  SseProviderEvent,
  SseRevisingEvent,
  SseTitleEvent,
  SseVerifyEvent,
} from "@server/chat/types";

export interface ChatStreamHandlers {
  onText: (delta: string) => void;
  onTool: (name: string, detail: string, found?: string) => void;
  onCitations: (items: ChatCitation[]) => void;
  onFollowups: (items: string[]) => void;
  onVerify: (v: SseVerifyEvent) => void;
  /** The active inference provider (emitted once at stream start). Lets the UI badge
   *  "sovereign mode" when the query + corpus stay on an in-region host. */
  onProvider: (p: SseProviderEvent) => void;
  /** The model narrated before a tool call; that text was interstitial
   *  reasoning, not the answer. Discard the text streamed for the current round
   *  — the real answer streams fresh in a later turn. */
  onResetText: () => void;
  /** The model's final answer failed the grounding check; it is being re-run.
   *  Discard the answer text streamed so far — the revision replaces it. */
  onRevising: (v: SseRevisingEvent) => void;
  /** The corpus came back EMPTY for what was asked and the server filed a
   *  structured data-gap ticket. Lets the turn link the hole to the
   *  public backlog at /vacios instead of the signal dying with the request. */
  onGap: (g: SseGapEvent) => void;
  onError: (err: SseErrorEvent) => void;
  /** Terminal `done`. Carries the tier that answered. `expandable` is only set
   *  on an explicit brief; the product UI no longer offers a second, longer
   *  pass because first-shot answers already run at `full`. */
  onDone: (done: SseDoneEvent) => void;
  /** The answer was cut short: the server `done` carried `truncated:true`, or the
   *  reader hit EOF with no terminal `done`/`error` event (a severed stream). Keep
   *  the partial answer visible and flag it truncated — never badge it as complete. */
  onTruncated: () => void;
  /** Account history: the turn's rows are in Postgres (arrives AFTER `done`).
   *  Optional: a missing handler means the caller does not persist. */
  onPersisted?: (p: SsePersistedEvent) => void;
  /** Account history: Haiku title for a NEW conversation (arrives before `done`). */
  onTitle?: (t: SseTitleEvent) => void;
}

export interface ChatStreamInput {
  messages: ChatRequestMessage[];
  lang: ChatLang;
  context?: ChatPageContext;
  mode?: ChatMode;
  corpusOnly?: boolean;
  /** Per-turn join key between the shape-only `chat_query` analytics event and
   *  the private question log. See src/lib/generation-id.ts. */
  generationId?: string;
  /** Allowlisted OpenRouter answer-model slug from the composer selector. */
  model?: string;
  /** Account history: append to this conversation; null/absent → the server
   *  creates one lazily and returns its id on `done`. */
  conversationId?: string | null;
  signal?: AbortSignal;
}

/**
 * Classify a non-OK HTTP response from `/api/chat`.
 *
 * A healthy turn is ALWAYS `200` + an SSE body: the handler encodes even its
 * own refusals (`rate_limited`, `bad_request`, `not_configured`) as an SSE
 * `error` event on a 200, precisely so the client can tell them apart. So every
 * status that lands here failed *before* the stream opened — transport, routing
 * or deployment — and none of them ever reached a model.
 *
 * This used to report all of them as `code: "upstream"`. That is the one code
 * that means "the inference provider failed", and it is what `errorMessage()`
 * turns into provider copy and what `chat_fail` reports. The cost was not
 * cosmetic: with `CHAT_ENABLED` unset the endpoint answers `403 chat_disabled`
 * on EVERY turn, and the whole product read as intermittent provider flakiness
 * instead of one unset lever — an operator-side condition the reader was
 * invited to retry forever. `not_configured` already has honest copy
 * (`errorConfig`) and `rate_limited` already has `errorRate`; they simply never
 * arrived. `status` rides along so `chat_fail` is diagnosable from one event.
 */
export function httpFailureEvent(status: number): SseErrorEvent {
  const message = `http_${status}`;
  // 401/403: this deployment refuses to serve chat (`chat_disabled`).
  // 404/405: the function is not deployed, or a stale shell is calling a route
  // that moved. Both are operator-side, and neither is worth a reader's retry.
  if (status === 401 || status === 403 || status === 404 || status === 405) {
    return { code: "not_configured", message, status };
  }
  if (status === 429) return { code: "rate_limited", message, status };
  if (status === 413) return { code: "bad_request", message, status };
  // 408 and every 5xx are the genuinely transient ones — the only shape where
  // "retry" is honest advice. `unavailable` is what selects that copy.
  if (status === 408 || status >= 500) {
    return { code: "upstream", message, status, reason: "unavailable" };
  }
  if (status >= 400) return { code: "bad_request", message, status };
  return { code: "internal", message, status };
}

/** POST the conversation and dispatch SSE events until the stream ends. */
export async function streamChat(input: ChatStreamInput, h: ChatStreamHandlers): Promise<void> {
  let res: Response;
  try {
    res = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...analyticsIdentityHeaders() },
      body: JSON.stringify({
        messages: input.messages,
        lang: input.lang,
        context: input.context,
        mode: input.mode,
        corpusOnly: input.corpusOnly,
        generation_id: input.generationId,
        ...(input.model ? { model: input.model } : {}),
        ...(input.conversationId ? { conversationId: input.conversationId } : {}),
      }),
      signal: input.signal,
    });
  } catch (e) {
    if ((e as Error).name === "AbortError") return;
    h.onError({ code: "internal", message: "network_error" });
    return;
  }

  if (!res.ok) {
    h.onError(httpFailureEvent(res.status));
    return;
  }
  if (!res.body) {
    // 200 with no readable body — never a model failure, so never `upstream`.
    h.onError({ code: "internal", message: "empty_body", status: res.status });
    return;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  // Whether a terminal `done`/`error` event arrived. A reader EOF without one is a
  // severed stream (truncated), not success — see the sentinel after the read loop.
  let sawTerminal = false;

  const dispatch = (block: string) => {
    let event = "message";
    const dataLines: string[] = [];
    for (const line of block.split("\n")) {
      if (line.startsWith("event:")) event = line.slice(6).trim();
      else if (line.startsWith("data:")) dataLines.push(line.slice(5).trim());
    }
    if (!dataLines.length) return;
    let payload: unknown;
    try {
      payload = JSON.parse(dataLines.join("\n"));
    } catch {
      return;
    }
    switch (event) {
      case "text":
        h.onText((payload as { d: string }).d);
        break;
      case "tool": {
        const p = payload as { name: string; detail: string; found?: string };
        h.onTool(p.name, p.detail, p.found);
        break;
      }
      case "citations":
        h.onCitations((payload as { items: ChatCitation[] }).items);
        break;
      case "followups":
        h.onFollowups((payload as { items: string[] }).items);
        break;
      case "verify":
        h.onVerify(payload as SseVerifyEvent);
        break;
      case "provider":
        h.onProvider(payload as SseProviderEvent);
        break;
      case "reset_text":
        h.onResetText();
        break;
      case "revising":
        h.onRevising(payload as SseRevisingEvent);
        break;
      case "gap":
        h.onGap(payload as SseGapEvent);
        break;
      case "persisted":
        h.onPersisted?.(payload as SsePersistedEvent);
        break;
      case "title":
        h.onTitle?.(payload as SseTitleEvent);
        break;
      case "error":
        sawTerminal = true;
        h.onError(payload as SseErrorEvent);
        break;
      case "done": {
        sawTerminal = true;
        const done = payload as SseDoneEvent;
        // A server-side truncation (max_tokens / wall-clock budget) rides on the
        // done payload; surface it before normal completion so the turn is never
        // stamped complete. A truncated answer is never `expandable` server-side,
        // so the two flags cannot both drive an affordance on the same turn.
        if (done.truncated === true) h.onTruncated();
        h.onDone(done);
        break;
      }
    }
  };

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      // SSE events are separated by a blank line.
      let idx: number;
      while ((idx = buffer.indexOf("\n\n")) !== -1) {
        const block = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 2);
        if (block.trim()) dispatch(block);
      }
    }
    // Reached EOF cleanly. If no terminal `done`/`error` event arrived, the stream
    // was severed mid-answer: mark the partial truncated rather than letting it
    // stand as complete. A user Stop throws AbortError and is handled in catch, so
    // it can never be misclassified here. Do NOT route this to onError — that would
    // discard the partial answer.
    // `onDone` is deliberately NOT called here: a severed stream never completed,
    // and stamping it `done` would let a partial answer inherit a completed
    // turn's affordances. The store finalizes the turn when streamChat returns.
    if (!sawTerminal) h.onTruncated();
  } catch (e) {
    // A user Stop is not a failure.
    if ((e as Error).name === "AbortError") return;
    // A throw here is the SAME real-world event as the EOF sentinel above — the
    // connection died while the answer was streaming — and it earns the same
    // disclosure. Whether a severed stream surfaces as a clean EOF or as a
    // rejected `read()` is a detail of how the transport happened to fail; it is
    // not something the reader can perceive, so it must not decide what the
    // reader is told. Without this the two halves diverged: the EOF half flagged
    // the partial "cut short", while this half rendered the very same fragment
    // under a generic error caveat that never said the text above was
    // incomplete — a partial answer presented as if it were whole.
    //
    // Gated on `!sawTerminal` for the same reason the EOF path is: once `done`
    // or `error` arrived, the turn already reported its own outcome honestly. A
    // throw after that is a connection teardown, and re-reporting it would both
    // stamp a COMPLETED answer with an error banner and mint a `chat_fail` for
    // a turn that did not fail.
    if (sawTerminal) return;
    h.onTruncated();
    // Still reported: `stream_error` is the transport-side cause a `chat_fail`
    // needs to be diagnosable. `onTruncated` is what the READER is owed;
    // `onError` is what the operator is owed. They are not substitutes.
    h.onError({ code: "internal", message: "stream_error" });
  }
}
