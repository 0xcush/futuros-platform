import { test, expect } from "bun:test";
import { beginTrackedChatTurn, chatFailCause, chatFeedbackProps, chatShapeProps } from "./chat-analytics";

test("chat_query / chat_submit share one generation_id and never carry the question", () => {
  const props = chatShapeProps(
    {
      length: 18,
      lang: "es",
      follow_up: false,
      mode: "full",
      route: "/atlas",
      country: "CHL",
      model: "anthropic/claude-sonnet-4.6",
    },
    "g_1",
  );
  expect(props.generation_id).toBe("g_1");
  expect(props.length).toBe(18);
  expect(JSON.stringify(props)).not.toMatch(/pregunta|PIB|question/i);
});

test("beginTrackedChatTurn mints an opaque join key", () => {
  const id = beginTrackedChatTurn({ length: 4, lang: "es", follow_up: true }, { via: "starter" });
  expect(id.length).toBeGreaterThan(8);
  expect(id).not.toContain("@");
  expect(id).not.toContain(" ");
});

test("absent mode tracks as the product default 'full', never the retired 'normal'", () => {
  // The server resolves an absent/retired mode to "full" (handler.parseChatRequest),
  // so client events must say the same or joins on mode break between
  // chat_submit and the server's chat_generation.
  const props = chatShapeProps({ length: 9, lang: "pt", follow_up: false }, "g_2");
  expect(props.mode).toBe("full");
});

test("an explicit mode is tracked verbatim", () => {
  const props = chatShapeProps({ length: 9, lang: "es", follow_up: true, mode: "briefing" }, "g_3");
  expect(props.mode).toBe("briefing");
});

test("chat_feedback carries the turn's join snapshot: generation_id + country/mode/model", () => {
  const props = chatFeedbackProps("up", {
    generationId: "g_fb_1",
    country: "COL",
    mode: "briefing",
    model: "anthropic/claude-sonnet-4.6",
  });
  expect(props).toEqual({
    value: "up",
    generation_id: "g_fb_1",
    country: "COL",
    mode: "briefing",
    model: "anthropic/claude-sonnet-4.6",
  });
});

test("clearing feedback keeps the join key — the retraction must reach the same turn", () => {
  const props = chatFeedbackProps(undefined, { generationId: "g_fb_2", mode: "full" });
  expect(props.value).toBe("cleared");
  expect(props.generation_id).toBe("g_fb_2");
});

test("feedback without a snapshot (shared/legacy turn) emits value only — no undefined keys", () => {
  const props = chatFeedbackProps("down");
  expect(props).toEqual({ value: "down" });
  const partial = chatFeedbackProps("down", { generationId: "g_fb_3" });
  expect(partial).toEqual({ value: "down", generation_id: "g_fb_3" });
});

// ── chat_fail sub-cause ─────────────────────────────────────────────────────
// `code:"internal"` is minted by five unrelated conditions across the client
// and the server. Until the sub-cause rode along, a production
// `chat_fail code=internal` (the 2026-09-10 /atlas and /atlas/ARG signals) was
// untriageable: a reader losing their connection and a server exception were
// the same event.

test("every wire message that mints code=internal maps to a distinct cause", () => {
  // client: fetch threw / SSE reader threw — the request never reached, or the
  // stream was severed mid-answer.
  expect(chatFailCause("network_error")).toBe("network");
  expect(chatFailCause("stream_error")).toBe("stream");
  // server: an empty answer is an honest empty corpus result, NOT a crash…
  expect(chatFailCause("empty")).toBe("empty");
  // …and a genuine server exception is.
  expect(chatFailCause("internal")).toBe("server");
});

test("the non-internal codes keep their own causes", () => {
  expect(chatFailCause("request_declined")).toBe("declined");
  expect(chatFailCause("http_403")).toBe("http");
  expect(chatFailCause("http_500")).toBe("http");
});

test("free-text messages can never walk into an analytics property", () => {
  // rate-limit hints and body-validation messages are free text on the wire.
  expect(chatFailCause("too many requests; slow down; retry after 30s")).toBe("other");
  expect(chatFailCause("messages.0.content: expected string, got object")).toBe("other");
  expect(chatFailCause("request body too large")).toBe("other");
});

test("an absent or blank message yields no cause rather than a wrong one", () => {
  expect(chatFailCause(undefined)).toBeUndefined();
  expect(chatFailCause("")).toBeUndefined();
  expect(chatFailCause("   ")).toBeUndefined();
});

test("matching is case- and whitespace-insensitive, as the wire is not guaranteed normalized", () => {
  expect(chatFailCause(" Network_Error ")).toBe("network");
  expect(chatFailCause("EMPTY")).toBe("empty");
});
