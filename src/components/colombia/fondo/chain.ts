import type { FondoLedgerEntry } from "@/types/colombia";

/**
 * Browser-side verification of the Fondo Milagro hash chain.
 *
 * This is the second, independent implementation of the rule written by
 * `scripts/colombia/build-fixture-chain.ts`, and it has to agree with it byte
 * for byte:
 *
 *   prev_hash(0) = "0" * 64
 *   prev_hash(n) = hash(n-1)
 *   hash(n)      = sha256( prev_hash(n) + canonical(entry n sans `hash`) )
 *
 * Two implementations is the point rather than an accident. A ledger whose
 * integrity can only be checked by the same program that wrote it proves
 * nothing; the reader has to be able to recompute the digests themselves, in
 * their own browser, over the JSON they just downloaded. Everything here is
 * therefore WebCrypto and plain string work — no dependency a reader would have
 * to trust, and nothing that touches the network.
 */

/** Genesis `prev_hash`: 64 zeros. */
export const GENESIS = "0".repeat(64);

/** JSON with object keys sorted at every depth — the digest input is order-independent. */
export function canonical(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  const obj = value as Record<string, unknown>;
  const body = Object.keys(obj)
    .sort()
    .filter((k) => obj[k] !== undefined)
    .map((k) => `${JSON.stringify(k)}:${canonical(obj[k])}`)
    .join(",");
  return `{${body}}`;
}

/** sha-256 of a string as lowercase hex, via WebCrypto. */
export async function sha256Hex(input: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** The digest an entry must carry, given the hash of the entry before it. */
export async function entryHash(
  entry: Record<string, unknown>,
  prevHash: string,
): Promise<string> {
  const { hash: _drop, ...rest } = entry;
  void _drop;
  return sha256Hex(prevHash + canonical({ ...rest, prev_hash: prevHash }));
}

/** Why a chain broke — the reader is told which of the two links failed. */
export type ChainBreak = "prev_hash" | "hash";

export interface ChainResult {
  ok: boolean;
  /** Entries checked before the verdict (all of them when `ok`). */
  checked: number;
  /** Zero-based index of the first bad entry, or null when intact. */
  broken_index: number | null;
  /** Ledger id of the first bad entry, for a citizen-legible error line. */
  broken_id: string | null;
  broken_reason: ChainBreak | null;
  /** Hash of the last entry — the value that summarizes the whole ledger. */
  head: string | null;
  /** Milliseconds spent hashing, shown so the claim is testable, not asserted. */
  ms: number;
}

/**
 * Recompute every digest and report the first divergence.
 *
 * Stops at the first break on purpose: past that point every subsequent hash is
 * "wrong" as a consequence, and listing 60 derived failures would bury the one
 * row that actually changed.
 */
export async function verifyChain(entries: FondoLedgerEntry[]): Promise<ChainResult> {
  const started = Date.now();
  let prev = GENESIS;
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    if (e.prev_hash !== prev) {
      return {
        ok: false,
        checked: i,
        broken_index: i,
        broken_id: e.id,
        broken_reason: "prev_hash",
        head: null,
        ms: Date.now() - started,
      };
    }
    const want = await entryHash(e as unknown as Record<string, unknown>, prev);
    if (want !== e.hash) {
      return {
        ok: false,
        checked: i,
        broken_index: i,
        broken_id: e.id,
        broken_reason: "hash",
        head: null,
        ms: Date.now() - started,
      };
    }
    prev = e.hash;
  }
  return {
    ok: true,
    checked: entries.length,
    broken_index: null,
    broken_id: null,
    broken_reason: null,
    head: entries.length ? prev : null,
    ms: Date.now() - started,
  };
}

/** First 8 and last 4 hex chars — enough to compare two hashes by eye. */
export function shortHash(hash: string): string {
  return hash.length <= 16 ? hash : `${hash.slice(0, 8)}…${hash.slice(-4)}`;
}
