/**
 * Futuros API keys — hashed-at-rest prepaid credentials for MCP + programmatic chat.
 *
 * Plaintext keys look like `ft_live_<48 hex>` and are shown ONCE (Checkout success
 * page + Mailgun email). Redis stores sha256(pepper:plaintext) only.
 *
 * Balance is a dedicated integer key (`access:bal:v1:{id}`) so debit is a single
 * atomic DECRBY — if it goes negative we INCRBY back and refuse. Avoids Lua/JSON
 * mutation edge cases on Upstash REST.
 */

import { createHash, randomBytes } from "node:crypto";
import { readUpstashEnv, upstashConfigured, type UpstashEnv } from "../trust/store.js";
import type { CreditPackId } from "./pricing.js";

export const KEY_PREFIX = "ft_live_";
const KEY_BYTES = 24; // 48 hex chars after prefix
const META_PREFIX = "access:key:v1:";
const BAL_PREFIX = "access:bal:v1:";
const HASH_INDEX = "access:hash:v1:";
const EMAIL_INDEX = "access:email:v1:";
const EVENT_DEDUP = "access:stripe:evt:";

export interface AccessKeyRecord {
  key_id: string;
  key_hash: string;
  email_hash: string;
  created_at: string;
  last_pack?: CreditPackId;
  last_session_id?: string;
  revoked?: boolean;
}

export interface MintResult {
  record: AccessKeyRecord;
  plaintext: string;
  credits: number;
}

type FetchLike = (
  url: string,
  init: { method: string; headers: Record<string, string>; body?: string },
) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown>; text: () => Promise<string> }>;

function pepper(env: Record<string, string | undefined>): string {
  const p = env.ACCESS_KEY_PEPPER?.trim();
  if (!p) throw new Error("ACCESS_KEY_PEPPER is required to mint or verify keys");
  return p;
}

export function hashKey(plaintext: string, env: Record<string, string | undefined>): string {
  return createHash("sha256").update(`${pepper(env)}:${plaintext}`).digest("hex");
}

export function hashEmail(email: string, env: Record<string, string | undefined>): string {
  return createHash("sha256").update(`${pepper(env)}:${email.trim().toLowerCase()}`).digest("hex");
}

export function mintPlaintextKey(): string {
  return `${KEY_PREFIX}${randomBytes(KEY_BYTES).toString("hex")}`;
}

export function isFuturosApiKeyShape(value: string): boolean {
  return /^ft_live_[0-9a-f]{48}$/i.test(value.trim());
}

async function redisCmd(e: UpstashEnv, command: (string | number)[], fetchImpl: FetchLike): Promise<unknown> {
  const res = await fetchImpl(e.url!, {
    method: "POST",
    headers: { Authorization: `Bearer ${e.token}`, "Content-Type": "application/json" },
    body: JSON.stringify(command),
  });
  if (!res.ok) throw new Error(`upstash ${res.status}`);
  const data = (await res.json()) as { result?: unknown; error?: string };
  if (data?.error) throw new Error(String(data.error));
  return data.result;
}

export function accessStoreConfigured(env: Record<string, string | undefined> = process.env): boolean {
  return upstashConfigured(readUpstashEnv(env)) && Boolean(env.ACCESS_KEY_PEPPER?.trim());
}

export async function mintAccessKey(opts: {
  email: string;
  credits: number;
  pack?: CreditPackId;
  sessionId?: string;
  env?: Record<string, string | undefined>;
  fetchImpl?: FetchLike;
}): Promise<MintResult> {
  const env = opts.env ?? (process.env as Record<string, string | undefined>);
  const e = readUpstashEnv(env);
  if (!upstashConfigured(e)) throw new Error("store_not_configured");
  if (!env.ACCESS_KEY_PEPPER?.trim()) throw new Error("ACCESS_KEY_PEPPER missing");

  const plaintext = mintPlaintextKey();
  const key_hash = hashKey(plaintext, env);
  const key_id = key_hash.slice(0, 16);
  const email_hash = hashEmail(opts.email, env);
  const credits = Math.max(0, Math.floor(opts.credits));
  const record: AccessKeyRecord = {
    key_id,
    key_hash,
    email_hash,
    created_at: new Date().toISOString(),
    last_pack: opts.pack,
    last_session_id: opts.sessionId,
  };

  const fetchImpl = opts.fetchImpl ?? (fetch as unknown as FetchLike);
  await redisCmd(e, ["SET", `${META_PREFIX}${key_id}`, JSON.stringify(record)], fetchImpl);
  await redisCmd(e, ["SET", `${BAL_PREFIX}${key_id}`, credits], fetchImpl);
  await redisCmd(e, ["SET", `${HASH_INDEX}${key_hash}`, key_id], fetchImpl);
  await redisCmd(e, ["SET", `${EMAIL_INDEX}${email_hash}`, key_id], fetchImpl);
  return { record, plaintext, credits };
}

export async function findAccessKey(
  plaintext: string,
  env: Record<string, string | undefined> = process.env,
  fetchImpl: FetchLike = fetch as unknown as FetchLike,
): Promise<(AccessKeyRecord & { credits: number }) | null> {
  if (!isFuturosApiKeyShape(plaintext)) return null;
  const e = readUpstashEnv(env);
  if (!upstashConfigured(e) || !env.ACCESS_KEY_PEPPER?.trim()) return null;
  const key_hash = hashKey(plaintext.trim(), env);
  const keyId = await redisCmd(e, ["GET", `${HASH_INDEX}${key_hash}`], fetchImpl);
  if (typeof keyId !== "string" || !keyId) return null;
  const raw = await redisCmd(e, ["GET", `${META_PREFIX}${keyId}`], fetchImpl);
  if (typeof raw !== "string" || !raw) return null;
  try {
    const rec = JSON.parse(raw) as AccessKeyRecord;
    if (rec.revoked || rec.key_hash !== key_hash) return null;
    const bal = await redisCmd(e, ["GET", `${BAL_PREFIX}${keyId}`], fetchImpl);
    const credits = typeof bal === "number" ? bal : Number(bal) || 0;
    return { ...rec, credits };
  } catch {
    return null;
  }
}

export async function debitCredits(
  plaintext: string,
  cost: number,
  env: Record<string, string | undefined> = process.env,
  fetchImpl: FetchLike = fetch as unknown as FetchLike,
): Promise<{ ok: true; remaining: number; key_id: string } | { ok: false; reason: "invalid" | "insufficient" | "store" }> {
  const rec = await findAccessKey(plaintext, env, fetchImpl);
  if (!rec) return { ok: false, reason: "invalid" };
  if (cost <= 0) return { ok: true, remaining: rec.credits, key_id: rec.key_id };

  const e = readUpstashEnv(env);
  if (!upstashConfigured(e)) return { ok: false, reason: "store" };

  try {
    const after = await redisCmd(e, ["DECRBY", `${BAL_PREFIX}${rec.key_id}`, Math.floor(cost)], fetchImpl);
    const remaining = typeof after === "number" ? after : Number(after);
    if (!Number.isFinite(remaining)) return { ok: false, reason: "store" };
    if (remaining < 0) {
      await redisCmd(e, ["INCRBY", `${BAL_PREFIX}${rec.key_id}`, Math.floor(cost)], fetchImpl);
      return { ok: false, reason: "insufficient" };
    }
    return { ok: true, remaining, key_id: rec.key_id };
  } catch {
    return { ok: false, reason: "store" };
  }
}

export async function creditOrMint(opts: {
  email: string;
  credits: number;
  pack: CreditPackId;
  sessionId: string;
  env?: Record<string, string | undefined>;
  fetchImpl?: FetchLike;
}): Promise<{ plaintext: string | null; key_id: string; credits: number; minted: boolean }> {
  const env = opts.env ?? (process.env as Record<string, string | undefined>);
  const e = readUpstashEnv(env);
  if (!upstashConfigured(e)) throw new Error("store_not_configured");
  const fetchImpl = opts.fetchImpl ?? (fetch as unknown as FetchLike);
  const add = Math.floor(opts.credits);

  const seen = await redisCmd(e, ["GET", `${EVENT_DEDUP}${opts.sessionId}`], fetchImpl);
  if (typeof seen === "string" && seen) {
    const bal = await redisCmd(e, ["GET", `${BAL_PREFIX}${seen}`], fetchImpl);
    return {
      plaintext: null,
      key_id: seen,
      credits: typeof bal === "number" ? bal : Number(bal) || 0,
      minted: false,
    };
  }

  const email_hash = hashEmail(opts.email, env);
  const existingId = await redisCmd(e, ["GET", `${EMAIL_INDEX}${email_hash}`], fetchImpl);
  if (typeof existingId === "string" && existingId) {
    const raw = await redisCmd(e, ["GET", `${META_PREFIX}${existingId}`], fetchImpl);
    if (typeof raw === "string") {
      const rec = JSON.parse(raw) as AccessKeyRecord;
      if (!rec.revoked) {
        const after = await redisCmd(e, ["INCRBY", `${BAL_PREFIX}${existingId}`, add], fetchImpl);
        rec.last_pack = opts.pack;
        rec.last_session_id = opts.sessionId;
        await redisCmd(e, ["SET", `${META_PREFIX}${existingId}`, JSON.stringify(rec)], fetchImpl);
        await redisCmd(e, ["SET", `${EVENT_DEDUP}${opts.sessionId}`, existingId, "EX", 60 * 60 * 24 * 30], fetchImpl);
        return {
          plaintext: null,
          key_id: existingId,
          credits: typeof after === "number" ? after : Number(after) || 0,
          minted: false,
        };
      }
    }
  }

  const minted = await mintAccessKey({
    email: opts.email,
    credits: add,
    pack: opts.pack,
    sessionId: opts.sessionId,
    env,
    fetchImpl,
  });
  await redisCmd(e, ["SET", `${EVENT_DEDUP}${opts.sessionId}`, minted.record.key_id, "EX", 60 * 60 * 24 * 30], fetchImpl);
  return {
    plaintext: minted.plaintext,
    key_id: minted.record.key_id,
    credits: minted.credits,
    minted: true,
  };
}
