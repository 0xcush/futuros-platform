// Semantic search over the baked embedding index (public/data/search-index.json).
//
// Runtime (here) embeds the query with Voyage and ranks the baked vectors by
// cosine. The bake script (scripts/build-search-index.ts) imports embedTexts +
// EMBED_MODEL from this same module so the index and the query use one model.
//
// Graceful degradation is the contract: if the index file is missing OR no
// Voyage key is set, semanticSearch returns null and the caller falls back to
// the keyword ranker. So the chat works with zero extra config; the semantic
// upgrade is purely additive when the index + key are present.
//
// Vectors are stored unit-normalized and int8-quantized (value = round(x*127)),
// so a plain dot product against a unit-normalized query ≈ cosine similarity —
// no per-vector scale to carry. Keeps the index ~4× smaller than float32.
//
// STALENESS: the bake is a manual, key-gated script and is NOT part of the
// prebuild chain (embedding needs network + VOYAGE_API_KEY, which the build
// environment may not have) — so the baked index trails the corpus after every
// data-lane merge until someone re-runs
//   VOYAGE_API_KEY=... bun run build:search-index
// Records missing from the bake never rank here. Two compensations exist in
// tools-generic.ts: keywordSearch ranks the LIVE index files (and falls back to
// the baked entries only for cell-mode datasets it cannot enumerate), and
// semanticIndexDrift reports baked-vs-live counts inside every hybrid
// search_corpus result so the staleness is visible to the model, not silent.

import type { DataSource } from "./data.js";

export const EMBED_MODEL = (typeof process !== "undefined" && process.env?.CHAT_EMBED_MODEL) || "voyage-3-lite";
export const EMBED_DIM = 512;

// Anti-amplification ceiling on any caller-supplied text that leaves this module
// for Voyage's METERED endpoints (embeddings + rerank, both billed per token on
// Futuros' key). The query is attacker-chosen — it arrives verbatim from a chat
// message or an /api/mcp tools/call — and the only other ceiling on it is the
// 256 KB request-body cap, so without this one request can bill hundreds of
// kilobytes of arbitrary text and a modest request rate turns into megabytes per
// minute of someone else's spend. No genuine search query needs more than a
// phrase: 512 chars is far past any human phrasing (and past what the 0.4 cosine
// floor can usefully discriminate) while being far below the volume that makes
// billing-by-token abuse worthwhile. Truncation degrades nothing real — an
// over-long query was never going to retrieve well.
export const MAX_QUERY_CHARS = 512;

interface IndexEntry {
  dataset_id: string;
  ref: Record<string, string>;
  title: string;
  snippet: string;
  country?: string;
  parameter?: string;
  v: string; // base64 of an int8 array (unit-normalized × 127)
}

/** Decode a base64 int8 vector. Int8Array coerces 0..255 bytes to signed. */
function decodeI8(b64: string): Int8Array {
  const bin = atob(b64);
  const out = new Int8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
interface SearchIndex {
  model: string;
  dim: number;
  quant: string;
  count: number;
  entries: IndexEntry[];
}

function voyageKey(): string | undefined {
  const v = typeof process !== "undefined" ? process.env?.VOYAGE_API_KEY?.trim() : undefined;
  return v || undefined;
}

/** Embed texts via Voyage. Returns null if no key or the call fails — callers
 *  treat null as "semantic unavailable" and degrade. inputType: "query" for a
 *  search query, "document" when baking the index. */
export async function embedTexts(texts: string[], inputType: "query" | "document"): Promise<number[][] | null> {
  const key = voyageKey();
  if (!key || !texts.length) return null;
  try {
    const res = await fetch("https://api.voyageai.com/v1/embeddings", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      // voyage-3-lite is natively 512-dim; omit output_dimension (lite models
      // reject it). EMBED_DIM is metadata only — the runtime tolerates the
      // actual returned dim via min(q.length, vec.length).
      body: JSON.stringify({ input: texts, model: EMBED_MODEL, input_type: inputType }),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { data: { embedding: number[]; index: number }[] };
    const out: number[][] = new Array(texts.length);
    for (const d of json.data) out[d.index] = d.embedding;
    return out;
  } catch {
    return null;
  }
}

export const RERANK_MODEL = (typeof process !== "undefined" && process.env?.CHAT_RERANK_MODEL) || "rerank-2.5-lite";

/** Cross-encoder rerank via Voyage. Returns the input indices reordered by
 *  relevance (best first), capped at topK — or null when unavailable (no key /
 *  too few docs / error) so callers keep their prior order. Research (frontier
 *  deep-research, 2026-06): retrieval is the dominant driver of attribution
 *  quality; a reranker over hybrid candidates is the highest-leverage next lever.
 *  rerank-2.5-lite is multilingual — fits the es/pt/en corpus. */
export async function rerank(query: string, documents: string[], topK: number): Promise<number[] | null> {
  const key = voyageKey();
  if (!key || documents.length < 2 || !query.trim()) return null;
  try {
    const res = await fetch("https://api.voyageai.com/v1/rerank", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      // Re-apply the query cap at the paid boundary itself, not only at the
      // callers': this function is exported and every future caller would
      // otherwise have to remember the guard. `documents` needs no cap — they
      // are corpus-derived title/snippet pairs from a pool the caller bounds,
      // never caller-supplied text.
      body: JSON.stringify({ query: query.slice(0, MAX_QUERY_CHARS), documents, model: RERANK_MODEL, top_k: Math.min(topK, documents.length) }),
    });
    if (!res.ok) return null;
    // Voyage returns the ranked list under `data` (same envelope as embeddings);
    // accept `results` too in case the shape changes.
    const json = (await res.json()) as { data?: { index: number }[]; results?: { index: number }[] };
    const ranked = json.data ?? json.results;
    if (!ranked?.length) return null;
    return ranked.map((r) => r.index).filter((i) => i >= 0 && i < documents.length);
  } catch {
    return null;
  }
}

export function normalize(v: number[]): Float32Array {
  let norm = 0;
  for (const x of v) norm += x * x;
  norm = Math.sqrt(norm) || 1;
  const out = new Float32Array(v.length);
  for (let i = 0; i < v.length; i++) out[i] = v[i] / norm;
  return out;
}

/** Unit-normalize then int8-quantize to [-127,127] for compact storage. */
export function quantize(v: number[]): number[] {
  const u = normalize(v);
  const out = new Array(u.length);
  for (let i = 0; i < u.length; i++) out[i] = Math.max(-127, Math.min(127, Math.round(u[i] * 127)));
  return out;
}

export interface SemanticHit {
  dataset_id: string;
  ref: Record<string, string>;
  title: string;
  snippet: string;
  score: number;
}

/** Returns ranked hits, or null when semantic search is unavailable (no index
 *  file or no Voyage key) so the caller can fall back to keyword search. */
export async function semanticSearch(
  args: Record<string, unknown>,
  data: DataSource,
  limit: number,
): Promise<SemanticHit[] | null> {
  // Truncate BEFORE the embed call: this is the entry point where caller-chosen
  // text first becomes a metered Voyage request (see MAX_QUERY_CHARS).
  const query = String(args.query ?? "").trim().slice(0, MAX_QUERY_CHARS);
  if (!query) return null;

  const index = await data.readJson<SearchIndex>("search-index.json");
  if (!index || !Array.isArray(index.entries) || !index.entries.length) return null;

  const embedded = await embedTexts([query], "query");
  if (!embedded || !embedded[0]) return null;
  const q = normalize(embedded[0]);

  const only = Array.isArray(args.datasets) ? new Set(args.datasets.map(String)) : null;
  const country = args.country ? String(args.country).toUpperCase() : null;
  const parameter = args.parameter ? String(args.parameter) : null;

  const scored: SemanticHit[] = [];
  for (const e of index.entries) {
    if (only && !only.has(e.dataset_id)) continue;
    if (country && e.country && e.country.toUpperCase() !== country) continue;
    if (parameter && e.parameter && e.parameter !== parameter) continue;
    const ev = decodeI8(e.v);
    let dot = 0;
    const n = Math.min(q.length, ev.length);
    for (let i = 0; i < n; i++) dot += q[i] * ev[i];
    scored.push({ dataset_id: e.dataset_id, ref: e.ref, title: e.title, snippet: e.snippet, score: dot / 127 });
  }
  scored.sort((a, b) => b.score - a.score);
  // Drop weak matches so the model isn't fed noise on an out-of-corpus query.
  // 0.40 is calibrated by the abstention eval (scripts/eval-retrieval.ts): on the
  // labeled set it rejects 100% of out-of-corpus queries while every in-corpus
  // relevant hit (min cosine 0.51) clears it — a clean 0.11 separation gap. 0.35
  // leaked one off-topic query (top 0.392). The BM25 arm still backs up lexical
  // recall for anything this semantic floor drops.
  // CAVEAT: this number was fitted on Spanish and English cases only. The labeled
  // set now carries 9 Portuguese cases (scripts/retrieval-cases.ts) but the eval
  // that would re-fit the floor against them needs VOYAGE_API_KEY and has not been
  // re-run, so 0.40 remains an es/en number applied to cross-lingual PT→ES
  // retrieval, whose cosines run systematically lower. Erring high here means a
  // Brazilian user is told the corpus lacks a record it holds, so do NOT tighten
  // this without re-running `bun run eval:retrieval` over the PT cases; loosening
  // it is equally unsafe blind, since the same set includes a PT out-of-corpus
  // case that must keep being rejected. The accent-folded BM25 arm is the safety
  // net for PT queries in the meantime, and search_corpus fuses both arms.
  return scored.filter((h) => h.score > 0.4).slice(0, limit);
}
