// Chat product events. `chat_query` stays shape-only (existing). These add
// the funnel steps the collection plan was missing — still no question text
// on the client. The words travel on the server `chat_generation` / `$ai_generation`.

import { newGenerationId } from "./generation-id";
import { track } from "./analytics";

export type ChatComposerSurface = "launcher" | "sala" | "shortcut" | "share";
/** "programmatic" = a send no UI surface pre-tracked (tour seed, future callers):
 *  the store fallback-tracks it so every turn that leaves the client is a submit. */
export type ChatSubmitVia = "typed" | "starter" | "followup" | "sala" | "retry" | "programmatic";

export interface ChatTurnShape {
  length: number;
  lang: string;
  follow_up: boolean;
  mode?: string;
  route?: string;
  country?: string;
  parameter?: string;
  model?: string;
}

export function chatShapeProps(shape: ChatTurnShape, generationId: string): Record<string, unknown> {
  return {
    length: shape.length,
    lang: shape.lang,
    follow_up: shape.follow_up,
    // The server resolves an absent mode to "full" (the product default), so the
    // tracked default must match or mode joins against chat_generation break.
    mode: shape.mode ?? "full",
    route: shape.route,
    country: shape.country,
    parameter: shape.parameter,
    generation_id: generationId,
    model: shape.model,
  };
}

/** Existing `chat_query` + new `chat_submit`. Returns the join key. */
export function beginTrackedChatTurn(
  shape: ChatTurnShape,
  extra?: { surface?: ChatComposerSurface; retry?: boolean; via?: ChatSubmitVia },
): string {
  const generationId = newGenerationId();
  const props = chatShapeProps(shape, generationId);
  track("chat_query", props);
  track("chat_submit", {
    ...props,
    ...(extra?.surface ? { surface: extra.surface } : {}),
    ...(extra?.via ? { via: extra.via } : {}),
    ...(extra?.retry ? { retry: true } : {}),
  });
  return generationId;
}

export function trackChatComposerOpen(surface: ChatComposerSurface): void {
  track("chat_composer_open", { surface });
}

export function trackChatEmpty(surface: ChatComposerSurface = "launcher"): void {
  track("chat_empty", { surface });
}

/** Secret-free sub-cause of a `chat_fail`, derived from the SSE error's
 *  `message` field.
 *
 *  Why it exists: `code:"internal"` is minted by FIVE unrelated conditions —
 *  a `fetch()` that threw before the request left the browser
 *  (`message:"network_error"`), an SSE reader that threw mid-answer
 *  (`"stream_error"`), a turn that produced no answer text at all
 *  (`"empty"` — an honest empty corpus result, not a crash), an unhandled
 *  exception inside the turn, and `runChat` throwing before the stream opened
 *  (both `"internal"`). Until now the store forwarded only `code`, `reason`
 *  and `status` to analytics, so `message` — the one field that separates
 *  those five — was dropped, and a `chat_fail code=internal` in production
 *  could not be triaged at all: a reader losing their connection and a server
 *  exception arrived as the same event. The 2026-09-10 `/atlas` and
 *  `/atlas/ARG` signals are exactly that shape.
 *
 *  ALLOWLISTED on purpose. Some messages on the wire are free text (a
 *  rate-limit hint, a body-validation message), and free text must never walk
 *  into an analytics property — anything unrecognized collapses to "other".
 *  `http_<status>` is folded to one bucket because `status` already rides
 *  alongside as its own prop. */
export type ChatFailCause = "network" | "stream" | "empty" | "server" | "http" | "declined" | "other";

const FAIL_CAUSE_BY_MESSAGE: Readonly<Record<string, ChatFailCause>> = {
  network_error: "network",
  stream_error: "stream",
  empty: "empty",
  internal: "server",
  request_declined: "declined",
};

export function chatFailCause(message: string | undefined): ChatFailCause | undefined {
  const m = message?.trim().toLowerCase();
  if (!m) return undefined;
  return FAIL_CAUSE_BY_MESSAGE[m] ?? (/^http_\d{3}$/.test(m) ? "http" : "other");
}

export function trackChatFail(code: string, extra?: Record<string, unknown>): void {
  track("chat_fail", { code, ...(extra ?? {}) });
}

export function trackChatStop(): void {
  track("chat_stop");
}

/** Send-time snapshot of the join props a turn's chat_query/chat_submit carried,
 *  stored on the ChatTurn so a rating minutes later (possibly after a route
 *  change or a sessionStorage restore) still joins chat_generation. */
export interface ChatFeedbackJoin {
  generationId: string;
  country?: string;
  mode?: string;
  model?: string;
}

/** Pure prop builder for chat_feedback: absent join fields are omitted, never
 *  sent as null/undefined, so a legacy or shared-conversation turn without a
 *  snapshot still emits a clean value-only event. */
export function chatFeedbackProps(
  value: "up" | "down" | undefined,
  join?: ChatFeedbackJoin,
): Record<string, unknown> {
  return {
    value: value ?? "cleared",
    ...(join?.generationId ? { generation_id: join.generationId } : {}),
    ...(join?.country ? { country: join.country } : {}),
    ...(join?.mode ? { mode: join.mode } : {}),
    ...(join?.model ? { model: join.model } : {}),
  };
}

export function trackChatFeedback(value: "up" | "down" | undefined, join?: ChatFeedbackJoin): void {
  track("chat_feedback", chatFeedbackProps(value, join));
}

export function trackChatRetry(): void {
  track("chat_retry");
}

export function trackChatShare(props: {
  ok: boolean;
  reason?: "too_long" | "clipboard";
  dropped?: number;
  turns?: number;
}): void {
  track("chat_share", props);
}

export function trackChatShareOpen(): void {
  track("chat_share_open", { surface: "hash" });
}

export function trackChatModelSelect(model: string): void {
  track("chat_model_select", { model });
}

export function trackChatCorpusToggle(on: boolean): void {
  track("chat_corpus_toggle", { on });
}
