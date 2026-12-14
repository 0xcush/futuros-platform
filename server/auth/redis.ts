// One Upstash REST pipeline helper for the auth modules (throttle counters,
// magic-link stash). Same wire format as server/http/rate-limit.ts:
// POST `${url}/pipeline` with a JSON array of commands, response is an array of
// `{ result }` / `{ error }` rows. Throws on transport or store errors so each
// caller can decide its own degraded behaviour.
import { readRateLimitStore } from "../http/rate-limit.js";
import type { Env } from "./env.js";

export interface RedisStore {
  url: string;
  token: string;
}

export type RedisFetch = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string },
) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

export type RedisCommand = Array<string | number>;

/** KV_REST_API_* or UPSTASH_REDIS_REST_*; null when neither pair is set. */
export function redisStoreFromEnv(env: Env = process.env): RedisStore | null {
  return readRateLimitStore(env);
}

export async function redisPipeline(
  store: RedisStore,
  commands: RedisCommand[],
  fetchImpl: RedisFetch = fetch as unknown as RedisFetch,
): Promise<unknown[]> {
  const res = await fetchImpl(`${store.url}/pipeline`, {
    method: "POST",
    headers: { Authorization: `Bearer ${store.token}`, "Content-Type": "application/json" },
    body: JSON.stringify(commands),
  });
  if (!res.ok) throw new Error(`upstash ${res.status}`);
  const rows = (await res.json()) as Array<{ result?: unknown; error?: string }>;
  if (!Array.isArray(rows) || rows.length < commands.length) throw new Error("upstash: malformed pipeline response");
  return rows.map((r) => {
    if (r && typeof r === "object" && r.error) throw new Error(String(r.error));
    return r?.result ?? null;
  });
}
