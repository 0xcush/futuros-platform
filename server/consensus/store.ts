// Consensus vote store — Upstash Redis over its REST API (plain fetch, no SDK).
//
// FROZEN anonymous baseline for /consenso. One Redis HASH:
//   consensus:v1   field = anon client id   value = encoded vote vector
// Written by the pre-accounts anonymous flow until 2026-10; READ-ONLY since
// accounts launched (new answers are civic_action rows, kind=consensus, via
// /api/civic). Nothing in the codebase writes to this hash any more.
//
// Configuration is optional: with no Redis env the store reports
// isConfigured()=false and the API degrades to local-only self-positioning —
// the page never breaks. Same precedence as the rate limiter and trust ledger
// (KV_REST_API_* then UPSTASH_REDIS_REST_* — see redis-env.ts).

import { readRedisRestEnv } from "../http/redis-env.js";

const redis = readRedisRestEnv(process.env);
const REST_URL = redis?.url ?? "";
const REST_TOKEN = redis?.token ?? "";

// Bump this key version whenever the statement set changes (vector length /
// meaning) so old vectors never mix with a new questionnaire.
const KEY = "consensus:v1";

/** Vote vectors are EXPECTED_LEN chars of 'a' | 'd' | 'p'. Keep in sync with
 *  the STATEMENTS list in src/routes/consenso.tsx. */
export const EXPECTED_LEN = 12;

const VOTES_RE = new RegExp(`^[adp]{${EXPECTED_LEN}}$`);

export function isConfigured(): boolean {
  return !!(REST_URL && REST_TOKEN);
}

/** Executes one Upstash REST command, returning its `result`. Injectable so the
 *  store's logic (cap enforcement, filtering) is unit-testable without network. */
export type Exec = (args: (string | number)[]) => Promise<unknown>;

export function validVotes(v: unknown): v is string {
  return typeof v === "string" && VOTES_RE.test(v);
}

async function cmd(args: (string | number)[]): Promise<unknown> {
  const res = await fetch(REST_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${REST_TOKEN}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(args),
  });
  if (!res.ok) throw new Error(`upstash ${res.status}`);
  const json = (await res.json()) as { result?: unknown };
  return json.result;
}

/** All anonymous vote vectors (no ids returned), invalid entries filtered out and
 *  the result capped for safety. Redis HVALS has no defined ordering, so the cap
 *  slice is an arbitrary bounded subset — NOT "most recent". `exec` is injectable
 *  for tests. */
export async function readAll(cap = 20000, exec: Exec = cmd): Promise<string[]> {
  const r = await exec(["HVALS", KEY]);
  const arr = Array.isArray(r) ? (r as string[]) : [];
  const clean = arr.filter((v) => validVotes(v));
  return clean.length > cap ? clean.slice(0, cap) : clean;
}
