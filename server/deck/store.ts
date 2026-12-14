// Append-only list of deck viewers. Same Upstash REST shape as the trust
// ledger, on its own key so a deck lead never lands in the public registry.

import { readUpstashEnv, upstashConfigured, type UpstashEnv } from "../trust/store.js";
import { VIEWERS_CAP, VIEWERS_KEY, type DeckLead } from "./session.js";

type FetchLike = (
  url: string,
  init: { method: string; headers: Record<string, string>; body?: string },
) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

async function cmd(e: UpstashEnv, command: (string | number)[], fetchImpl: FetchLike): Promise<unknown> {
  const res = await fetchImpl(e.url!, {
    method: "POST",
    headers: { Authorization: `Bearer ${e.token}`, "Content-Type": "application/json" },
    body: JSON.stringify(command),
  });
  if (!res.ok) throw new Error(`upstash ${res.status}`);
  const data = (await res.json()) as { result?: unknown; error?: string };
  if (data && typeof data === "object" && data.error) throw new Error(String(data.error));
  return data.result;
}

export async function appendDeckLead(
  env: Record<string, string | undefined>,
  lead: DeckLead,
  fetchImpl: FetchLike,
): Promise<{ ok: boolean; error?: string }> {
  const e = readUpstashEnv(env);
  if (!upstashConfigured(e)) return { ok: false, error: "store_not_configured" };
  try {
    await cmd(e, ["RPUSH", VIEWERS_KEY, JSON.stringify(lead)], fetchImpl);
    await cmd(e, ["LTRIM", VIEWERS_KEY, -VIEWERS_CAP, -1], fetchImpl);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "store_error" };
  }
}

export async function readDeckLeads(
  env: Record<string, string | undefined>,
  fetchImpl: FetchLike,
  limit = 200,
): Promise<{ ok: boolean; leads: DeckLead[]; error?: string }> {
  const e = readUpstashEnv(env);
  if (!upstashConfigured(e)) return { ok: false, leads: [], error: "store_not_configured" };
  const n = Math.min(Math.max(limit, 1), VIEWERS_CAP);
  try {
    const raw = await cmd(e, ["LRANGE", VIEWERS_KEY, -n, -1], fetchImpl);
    const rows = Array.isArray(raw) ? raw : [];
    const leads: DeckLead[] = [];
    for (const row of rows) {
      if (typeof row !== "string") continue;
      try {
        const parsed = JSON.parse(row) as DeckLead;
        if (parsed && typeof parsed.email === "string") leads.push(parsed);
      } catch {
        /* skip a corrupt row */
      }
    }
    leads.reverse();
    return { ok: true, leads };
  } catch (err) {
    return { ok: false, leads: [], error: err instanceof Error ? err.message : "store_error" };
  }
}
