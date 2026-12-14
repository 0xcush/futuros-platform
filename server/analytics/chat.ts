// Server-side chat analytics: `chat_generation` (product event with the
// question) + `$ai_generation` (PostHog LLM analytics). Client `chat_query`
// stays shape-only; this is the complementary server record.

import { captureServerEvent, captureServerException, type FetchLike } from "./posthog.js";
import type { AnalyticsIdentity } from "./identity.js";
import type { ChatLang, ChatMode, ChatRequest } from "../chat/types.js";

const ANSWER_CAP = 4000;

export interface ChatAnalyticsInput {
  req: ChatRequest;
  lang: ChatLang;
  mode: ChatMode;
  model: string;
  provider?: string;
  sovereign?: boolean;
  question: string;
  answer: string;
  status: string;
  errorCode?: string;
  usage: { input_tokens: number; output_tokens: number; cache_read_input_tokens: number };
  latencyMs: number;
  identity?: AnalyticsIdentity;
}

export function chatAnalyticsDistinctId(input: ChatAnalyticsInput): string {
  return input.identity?.distinctId || "server_chat";
}

export function chatGenerationProperties(input: ChatAnalyticsInput): Record<string, unknown> {
  return {
    generation_id: input.req.generation_id,
    question: input.question,
    length: input.question.length,
    lang: input.lang,
    mode: input.mode,
    route: input.req.context?.route,
    country: input.req.context?.country,
    parameter: input.req.context?.parameter,
    model: input.model,
    provider: input.provider,
    sovereign: input.sovereign === true,
    status: input.status,
    error_code: input.errorCode,
    input_tokens: input.usage.input_tokens,
    output_tokens: input.usage.output_tokens,
    cache_read_input_tokens: input.usage.cache_read_input_tokens,
    latency_ms: input.latencyMs,
  };
}

export function aiGenerationProperties(input: ChatAnalyticsInput): Record<string, unknown> {
  const isError = input.status === "error" || input.status === "empty";
  return {
    $ai_trace_id: input.req.generation_id || "chat",
    ...(input.identity?.sessionId ? { $ai_session_id: input.identity.sessionId } : {}),
    $ai_span_name: "chat_turn",
    $ai_model: input.model,
    $ai_provider: input.provider ?? "unknown",
    $ai_input: [{ role: "user", content: input.question }],
    $ai_output_choices: input.answer
      ? [{ role: "assistant", content: input.answer.slice(0, ANSWER_CAP) }]
      : [],
    $ai_input_tokens: input.usage.input_tokens,
    $ai_output_tokens: input.usage.output_tokens,
    $ai_cache_read_input_tokens: input.usage.cache_read_input_tokens,
    $ai_latency: input.latencyMs / 1000,
    $ai_stream: true,
    $ai_is_error: isError,
    ...(isError && input.errorCode ? { $ai_error: input.errorCode } : {}),
    generation_id: input.req.generation_id,
    lang: input.lang,
    mode: input.mode,
    route: input.req.context?.route,
    country: input.req.context?.country,
    status: input.status,
  };
}

/** Fire-and-forget. Never throws. */
export async function emitChatAnalytics(
  input: ChatAnalyticsInput,
  env: Record<string, string | undefined> = process.env,
  fetchImpl: FetchLike = fetch,
): Promise<void> {
  const distinctId = chatAnalyticsDistinctId(input);
  await Promise.all([
    captureServerEvent(
      { event: "chat_generation", distinctId, properties: chatGenerationProperties(input) },
      env,
      fetchImpl,
    ),
    captureServerEvent(
      { event: "$ai_generation", distinctId, properties: aiGenerationProperties(input) },
      env,
      fetchImpl,
    ),
    input.status === "error"
      ? captureServerException(distinctId, new Error(input.errorCode ?? "chat_error"), {
          generation_id: input.req.generation_id,
          route: input.req.context?.route,
        }, env, fetchImpl)
      : Promise.resolve(),
  ]);
}
