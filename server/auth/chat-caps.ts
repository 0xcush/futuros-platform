// Per-account daily chat cap (500 messages a day, adjustable via
// CHAT_USER_DAILY_MAX) and the headless-chat title. The cap rides the existing
// Upstash limiter as one fixed-window bucket per user per day, fail-closed with
// a tight per-isolate fallback when the store is unreachable (same posture as
// the per-IP chat limit in api/chat.ts). It applies to session and API-key
// callers alike: the account, not the credential, is what is metered.

import { rateLimitBatch, type RateLimitResult, type RateLimitSpec } from "../http/rate-limit.js";

export const CHAT_USER_DAILY_DEFAULT = 500;
export const CHAT_USER_DAILY_DEGRADED = 50;
export const DAY_MS = 86_400_000;

type Env = Record<string, string | undefined>;

export function chatUserDailyMax(env: Env = process.env): number {
  const n = Number.parseInt(env.CHAT_USER_DAILY_MAX ?? "", 10);
  return Number.isFinite(n) && n > 0 ? n : CHAT_USER_DAILY_DEFAULT;
}

export function userDailyChatSpec(userId: string, env: Env = process.env): RateLimitSpec {
  return {
    key: `chat:user:${userId}:day`,
    max: chatUserDailyMax(env),
    windowMs: DAY_MS,
    failClosed: true,
    degradedMax: CHAT_USER_DAILY_DEGRADED,
  };
}

type FetchLike = Parameters<typeof rateLimitBatch>[2];

export async function checkUserDailyCap(
  userId: string,
  env: Env = process.env,
  fetchImpl?: FetchLike,
  now: number = Date.now(),
): Promise<RateLimitResult> {
  const [r] = await rateLimitBatch([userDailyChatSpec(userId, env)], env, fetchImpl, now);
  return r!;
}

/** Optional client-chosen conversation title for headless chat
 *  (titled by the client, or "API"). Not part of parseChatRequest on purpose:
 *  it is persistence metadata, not generation input. */
export function apiTitleFromBody(raw: unknown): string | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const t = (raw as { title?: unknown }).title;
  if (typeof t !== "string") return undefined;
  const clean = t.replace(/\s+/g, " ").trim().slice(0, 60);
  return clean.length ? clean : undefined;
}

export const API_CHAT_DEFAULT_TITLE = "API";
