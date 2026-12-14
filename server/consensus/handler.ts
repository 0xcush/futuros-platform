// Shared request logic for GET /api/consensus, used by both the Vercel function
// (api/consensus.ts) and the Vite dev middleware. Never throws — it distinguishes
// two failure modes so the page can react correctly:
//   • UNCONFIGURED  → { configured:false }            (no Redis env at all)
//   • DEGRADED      → { configured:true, degraded:true } (env present, store call
//                                                          failed this request)
// In BOTH cases the page falls back to the identified answers only, but degraded
// is a transient store error worth surfacing/monitoring, not a missing setup.
//
// READ-ONLY (since accounts launched): the anonymous baseline is frozen; new
// consensus answers are civic_action rows written through /api/civic.

import { isConfigured, readAll } from "./store.js";

export interface ConsensusResponse {
  configured: boolean;
  /** True when configured but the Redis store call failed this request (transient),
   *  vs. configured:false which means no store is set up at all. */
  degraded?: boolean;
  n: number;
  /** Frozen anonymous vote vectors (each EXPECTED_LEN chars of a|d|p). No ids. */
  vectors: string[];
}

/** The store surface the handler depends on. Injectable so the degraded vs.
 *  unconfigured branching is unit-testable without a live Redis. */
export interface ConsensusStore {
  isConfigured(): boolean;
  readAll(): Promise<string[]>;
}

const realStore: ConsensusStore = { isConfigured, readAll: () => readAll() };

export async function handleConsensus(store: ConsensusStore = realStore): Promise<ConsensusResponse> {
  if (!store.isConfigured()) return { configured: false, n: 0, vectors: [] };
  try {
    const vectors = await store.readAll();
    return { configured: true, n: vectors.length, vectors };
  } catch {
    // Configured, but the store call failed — degraded, NOT unconfigured.
    return { configured: true, degraded: true, n: 0, vectors: [] };
  }
}
