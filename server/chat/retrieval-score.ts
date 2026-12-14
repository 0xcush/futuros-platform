// Offline retrieval scorer — pure (no network, no key), used by the retrieval
// eval (scripts/eval-retrieval.ts) and unit-tested deterministically here.
//
// It mirrors the cosine math in search.ts:semanticSearch but operates over an
// index loaded in-memory from any file path, so the eval can A/B two index
// builds (e.g. the plain index vs the contextualized re-bake). Kept separate
// from search.ts on purpose: the runtime chat path stays byte-stable and this
// module carries zero `fetch`/key surface, so it's safe to import from a script
// and to unit-test without any network.

/** One baked vector + its metadata (the shape persisted in search-index.json). */
export interface ScoreEntry {
  dataset_id: string;
  ref: Record<string, string>;
  title: string;
  snippet?: string;
  country?: string;
  parameter?: string;
  v: string; // base64 of an int8 array (unit-normalized × 127)
}

export interface ScoreFilters {
  datasets?: string[];
  country?: string;
  parameter?: string;
}

export interface ScoredHit {
  dataset_id: string;
  ref: Record<string, string>;
  title: string;
  snippet?: string;
  country?: string;
  parameter?: string;
  score: number;
}

/** Decode a base64 int8 vector. Int8Array coerces 0..255 bytes to signed. */
export function decodeI8(b64: string): Int8Array {
  const bin = atob(b64);
  const out = new Int8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Unit-normalize a query vector (the index vectors are already normalized). */
export function normalizeVec(v: number[]): Float32Array {
  let norm = 0;
  for (const x of v) norm += x * x;
  norm = Math.sqrt(norm) || 1;
  const out = new Float32Array(v.length);
  for (let i = 0; i < v.length; i++) out[i] = v[i] / norm;
  return out;
}

/**
 * Rank index entries against a query vector by cosine (dot product on
 * unit-normalized operands ÷ 127 to undo the int8 scale). Optional metadata
 * pre-filters mirror the runtime tool. Returns hits sorted best-first; no score
 * floor is applied (the eval wants the full ranking to compute recall@k / MRR).
 */
export function scoreEntries(
  queryVec: number[],
  entries: ScoreEntry[],
  filters: ScoreFilters = {},
  limit = Infinity,
): ScoredHit[] {
  const q = normalizeVec(queryVec);
  const only = filters.datasets && filters.datasets.length ? new Set(filters.datasets) : null;
  const country = filters.country ? filters.country.toUpperCase() : null;
  const parameter = filters.parameter ?? null;

  const scored: ScoredHit[] = [];
  for (const e of entries) {
    if (only && !only.has(e.dataset_id)) continue;
    if (country && e.country && e.country.toUpperCase() !== country) continue;
    if (parameter && e.parameter && e.parameter !== parameter) continue;
    const ev = decodeI8(e.v);
    let dot = 0;
    const n = Math.min(q.length, ev.length);
    for (let i = 0; i < n; i++) dot += q[i] * ev[i];
    scored.push({
      dataset_id: e.dataset_id,
      ref: e.ref,
      title: e.title,
      ...(e.snippet ? { snippet: e.snippet } : {}),
      ...(e.country ? { country: e.country } : {}),
      ...(e.parameter ? { parameter: e.parameter } : {}),
      score: dot / 127,
    });
  }
  scored.sort((a, b) => b.score - a.score);
  return Number.isFinite(limit) ? scored.slice(0, limit) : scored;
}
