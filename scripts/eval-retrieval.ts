#!/usr/bin/env bun
/**
 * eval-retrieval.ts — a continuous retrieval-quality eval for the chat's semantic
 * index (public/data/search-index.json). Distinct from the faithfulness eval
 * (which grades the answer model): this measures the RETRIEVER in isolation —
 * does the index surface the right record for a natural-language query? — with no
 * answer model in the loop, so it needs only VOYAGE_API_KEY and is fast + cheap.
 *
 * For each labeled case (scripts/retrieval-cases.ts) it embeds the query once,
 * ranks the whole index by cosine (scoreEntries, the same math as the runtime
 * search), and finds the rank of the first hit satisfying the case's `expect`.
 * Reports recall@1/3/5/10 and MRR, overall and per category.
 *
 * It also scores ABSTENTION: out-of-corpus negative cases must keep their top
 * cosine below the runtime floor (search.ts), or the chat would surface noise on
 * a question it can't answer. A floor sweep prints the positive-survival vs
 * negative-rejection tradeoff so the floor value is justified, not assumed.
 *
 * Modes:
 *   bun run scripts/eval-retrieval.ts                  # eval the committed index
 *   bun run scripts/eval-retrieval.ts path/to/idx.json # eval a specific index
 *   bun run scripts/eval-retrieval.ts --compare A.json B.json   # A/B two indexes
 *   bun run scripts/eval-retrieval.ts --rerank [N]              # semantic vs +Voyage rerank
 *
 * The --compare mode is the proof artifact for the contextual re-bake (#184):
 * run it with the pre-#184 index as A and the contextualized index as B to see
 * the recall delta the country/topic prefixing buys. Embeddings are computed once
 * and reused across both indexes (the query vector is index-independent), so an
 * A/B costs the same Voyage budget as a single run.
 *
 * Without VOYAGE_API_KEY it skips cleanly (exit 0) — safe to leave out of CI.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { embedTexts, rerank } from "../server/chat/search.js";
import { scoreEntries, type ScoreEntry, type ScoredHit } from "../server/chat/retrieval-score.js";
import { RETRIEVAL_CASES, RUNTIME_FLOOR, type RetrievalCase, type RetrievalExpect } from "./retrieval-cases.js";

const ROOT = new URL("..", import.meta.url).pathname;
const DEFAULT_INDEX = join(ROOT, "public", "data", "search-index.json");
const KS = [1, 3, 5, 10] as const;

interface IndexFile {
  model?: string;
  count?: number;
  entries: ScoreEntry[];
}

function loadIndex(path: string): IndexFile {
  const raw = JSON.parse(readFileSync(path, "utf8"));
  if (!raw?.entries?.length) throw new Error(`index ${path} has no entries`);
  return raw;
}

/** Does a ranked hit satisfy the case's expectation? */
function matches(hit: { dataset_id: string; ref: Record<string, string>; title: string; country?: string; parameter?: string }, e: RetrievalExpect): boolean {
  if (e.dataset_id && hit.dataset_id !== e.dataset_id) return false;
  if (e.country && (hit.country ?? "").toUpperCase() !== e.country.toUpperCase()) return false;
  if (e.parameter && hit.parameter !== e.parameter) return false;
  if (e.refId && hit.ref.id !== e.refId && hit.ref.slug !== e.refId) return false;
  if (e.titleIncludes && !hit.title.toLowerCase().includes(e.titleIncludes.toLowerCase())) return false;
  return true;
}

/** Rank (1-based) + cosine of the first relevant hit; rank 0 / score 0 if none. */
function firstRelevant(expect: RetrievalExpect, entries: ScoreEntry[], queryVec: number[]): { rank: number; score: number } {
  const hits = scoreEntries(queryVec, entries); // full ranking, no pre-filter — honest recall
  for (let i = 0; i < hits.length; i++) if (matches(hits[i], expect)) return { rank: i + 1, score: hits[i].score };
  return { rank: 0, score: 0 };
}

/** 1-based rank of the first hit in an ordered list satisfying expect (0 if none). */
function rankIn(hits: ScoredHit[], expect: RetrievalExpect): number {
  for (let i = 0; i < hits.length; i++) if (matches(hits[i], expect)) return i + 1;
  return 0;
}

/** Voyage cross-encoder rerank with capped backoff (a concurrent bake / the
 *  call's own rate can 429). Returns reordered hits, or the input order on failure. */
async function rerankHits(query: string, hits: ScoredHit[], topK: number): Promise<ScoredHit[]> {
  if (hits.length < 2) return hits;
  const docs = hits.map((h) => `${h.title}. ${h.snippet ?? ""}`.trim());
  let order = await rerank(query, docs, topK);
  for (let attempt = 1; !order && attempt <= 6; attempt++) {
    await new Promise((r) => setTimeout(r, Math.min(30_000, 5_000 * attempt)));
    order = await rerank(query, docs, topK);
  }
  return order ? order.map((i) => hits[i]) : hits;
}

/** Highest cosine any entry scores for a query — what the runtime floor gates. */
function topScore(entries: ScoreEntry[], queryVec: number[]): number {
  return scoreEntries(queryVec, entries, {}, 1)[0]?.score ?? 0;
}

interface Metrics {
  n: number;
  recall: Record<number, number>;
  mrr: number;
}

function aggregate(ranks: number[]): Metrics {
  const n = ranks.length || 1;
  const recall: Record<number, number> = {};
  for (const k of KS) recall[k] = ranks.filter((r) => r > 0 && r <= k).length / n;
  const mrr = ranks.reduce((s, r) => s + (r > 0 ? 1 / r : 0), 0) / n;
  return { n: ranks.length, recall, mrr };
}

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;

interface IndexEval {
  positives: Array<{ c: RetrievalCase; rank: number; score: number }>;
  negatives: Array<{ c: RetrievalCase; topScore: number }>;
}

function evalIndex(idx: IndexFile, queryVecs: number[][]): IndexEval {
  const positives: IndexEval["positives"] = [];
  const negatives: IndexEval["negatives"] = [];
  RETRIEVAL_CASES.forEach((c, i) => {
    if (c.negative) {
      negatives.push({ c, topScore: topScore(idx.entries, queryVecs[i]) });
    } else if (c.expect) {
      const { rank, score } = firstRelevant(c.expect, idx.entries, queryVecs[i]);
      positives.push({ c, rank, score });
    }
  });
  return { positives, negatives };
}

function printMetrics(label: string, m: Metrics): void {
  console.log(`\n${label}  (n=${m.n})`);
  console.log(`  recall@1=${pct(m.recall[1])}  @3=${pct(m.recall[3])}  @5=${pct(m.recall[5])}  @10=${pct(m.recall[10])}  MRR=${m.mrr.toFixed(3)}`);
}

function byCategory(perCase: Array<{ c: RetrievalCase; rank: number }>): Map<string, number[]> {
  const m = new Map<string, number[]>();
  for (const { c, rank } of perCase) {
    if (!m.has(c.category)) m.set(c.category, []);
    m.get(c.category)!.push(rank);
  }
  return m;
}

async function main() {
  const args = process.argv.slice(2);
  if (!process.env.VOYAGE_API_KEY) {
    console.log("[eval-retrieval] no VOYAGE_API_KEY — skipping (retrieval eval needs query embeddings).");
    process.exit(0);
  }

  // Embed every query once; the vector is index-independent so it's reused for A/B.
  // Retry with capped backoff — a concurrent index bake can saturate Voyage's TPM,
  // so a transient 429 shouldn't fail the eval.
  const queries = RETRIEVAL_CASES.map((c) => c.query);
  let queryVecs = await embedTexts(queries, "query");
  for (let attempt = 1; (!queryVecs || queryVecs.some((v) => !v?.length)) && attempt <= 8; attempt++) {
    const wait = Math.min(30_000, 5_000 * attempt);
    console.log(`[eval-retrieval] query embedding unavailable (likely rate limit) — retry ${attempt}/8 in ${wait / 1000}s`);
    await new Promise((r) => setTimeout(r, wait));
    queryVecs = await embedTexts(queries, "query");
  }
  if (!queryVecs || queryVecs.some((v) => !v?.length)) {
    console.error("[eval-retrieval] query embedding failed after retries (Voyage error / rate limit). Re-run.");
    process.exit(1);
  }

  // --rerank [N]: measure the Voyage cross-encoder's lift on the same index —
  // does reranking the top-N semantic candidates fix rank-1 (the recall@1 gap)?
  const rerankAt = args.indexOf("--rerank");
  if (rerankAt >= 0) {
    const N = Number(args[rerankAt + 1]) || 20;
    const path = args.find((a, i) => !a.startsWith("--") && i !== rerankAt + 1) ?? DEFAULT_INDEX;
    const idx = loadIndex(path);
    console.log(`[eval-retrieval] rerank eval — index ${path} (${idx.entries.length} vec), top-${N} → Voyage rerank\n`);
    const pos = RETRIEVAL_CASES.map((c, i) => ({ c, i })).filter((x) => !x.c.negative && x.c.expect);
    const base: number[] = [];
    const reranked: number[] = [];
    const moves: string[] = [];
    for (const { c, i } of pos) {
      const hits = scoreEntries(queryVecs[i], idx.entries);
      const bRank = rankIn(hits, c.expect!);
      base.push(bRank);
      // Rerank only reorders the top-N window; a relevant hit beyond it is unrecoverable.
      const window = hits.slice(0, N);
      const rr = await rerankHits(c.query, window, N);
      const rRankInWindow = rankIn(rr, c.expect!);
      const rRank = rRankInWindow > 0 ? rRankInWindow : bRank; // beyond window → unchanged
      reranked.push(rRank);
      if (rRank !== bRank) moves.push(`    ${rRank < bRank ? "▲" : "▼"} ${c.id.padEnd(20)} ${String(bRank).padStart(3)} → ${String(rRank).padStart(3)}`);
    }
    const mb = aggregate(base);
    const mr = aggregate(reranked);
    const row = (name: string, a: number, b: number, fmt: (x: number) => string) => {
      const d = b - a;
      console.log(`  ${name.padEnd(10)}  semantic ${fmt(a).padStart(7)}   +rerank ${fmt(b).padStart(7)}   Δ ${d > 0 ? "+" : ""}${fmt(d)}`);
    };
    console.log(`semantic-only  vs  semantic+rerank  (positives n=${mb.n}):`);
    for (const k of KS) row(`recall@${k}`, mb.recall[k], mr.recall[k], pct);
    row("MRR", mb.mrr, mr.mrr, (x) => x.toFixed(3));
    console.log("\n  movements (rank semantic→rerank):");
    console.log(moves.length ? moves.join("\n") : "    (no rank changes)");
    process.exit(0);
  }

  const compareAt = args.indexOf("--compare");
  if (compareAt >= 0) {
    const [aPath, bPath] = [args[compareAt + 1], args[compareAt + 2]];
    if (!aPath || !bPath) {
      console.error("usage: eval-retrieval.ts --compare <A.json> <B.json>");
      process.exit(2);
    }
    const A = evalIndex(loadIndex(aPath), queryVecs);
    const B = evalIndex(loadIndex(bPath), queryVecs);
    const ma = aggregate(A.positives.map((p) => p.rank));
    const mb = aggregate(B.positives.map((p) => p.rank));
    console.log(`\n═══ A/B retrieval comparison (positives n=${ma.n}) ═══`);
    console.log(`A = ${aPath}`);
    console.log(`B = ${bPath}\n`);
    const row = (name: string, a: number, b: number, fmt: (x: number) => string) => {
      const d = b - a;
      const sign = d > 0 ? "+" : "";
      console.log(`  ${name.padEnd(10)}  A ${fmt(a).padStart(7)}   B ${fmt(b).padStart(7)}   Δ ${sign}${fmt(d)}`);
    };
    for (const k of KS) row(`recall@${k}`, ma.recall[k], mb.recall[k], pct);
    row("MRR", ma.mrr, mb.mrr, (x) => x.toFixed(3));
    // Abstention margin: correctly-rejected negatives at the runtime floor.
    const rej = (e: IndexEval) => e.negatives.filter((n) => n.topScore < RUNTIME_FLOOR).length / (e.negatives.length || 1);
    row(`reject@${RUNTIME_FLOOR}`, rej(A), rej(B), pct);

    // Show cases that moved, so a regression or win is legible.
    console.log("\n  movements (rank A→B; lower is better, 0 = not found):");
    let moved = 0;
    A.positives.forEach((a, i) => {
      const b = B.positives[i];
      if (a.rank !== b.rank) {
        moved++;
        const better = b.rank > 0 && (a.rank === 0 || b.rank < a.rank);
        console.log(`    ${better ? "▲" : "▼"} ${a.c.id.padEnd(20)} ${String(a.rank).padStart(3)} → ${String(b.rank).padStart(3)}${a.c.contextual ? "  (contextual)" : ""}`);
      }
    });
    if (!moved) console.log("    (no rank changes)");
    process.exit(0);
  }

  // Single-index mode.
  const path = args.find((a) => !a.startsWith("--")) ?? DEFAULT_INDEX;
  const idx = loadIndex(path);
  const { positives, negatives } = evalIndex(idx, queryVecs);
  console.log(`[eval-retrieval] index ${path}  (${idx.entries.length} vectors, model ${idx.model ?? "?"})`);
  printMetrics("OVERALL (positives)", aggregate(positives.map((p) => p.rank)));

  console.log("\nby category:");
  for (const [cat, rs] of byCategory(positives)) {
    const m = aggregate(rs);
    console.log(`  ${cat.padEnd(15)} n=${String(m.n).padStart(2)}  recall@5=${pct(m.recall[5])}  MRR=${m.mrr.toFixed(3)}`);
  }

  // Abstention: out-of-corpus queries must score below the runtime floor.
  if (negatives.length) {
    const rejected = negatives.filter((n) => n.topScore < RUNTIME_FLOOR);
    const maxNeg = Math.max(...negatives.map((n) => n.topScore));
    const minPos = positives.length ? Math.min(...positives.filter((p) => p.rank > 0).map((p) => p.score)) : 0;
    console.log(`\nABSTENTION (n=${negatives.length}, floor=${RUNTIME_FLOOR})`);
    console.log(`  correctly rejected: ${pct(rejected.length / negatives.length)}  (${rejected.length}/${negatives.length})`);
    console.log(`  separation margin: max out-of-corpus score ${maxNeg.toFixed(3)}  vs  min in-corpus relevant score ${minPos.toFixed(3)}  → ${(minPos - maxNeg > 0 ? "clean gap " : "OVERLAP ")}${(minPos - maxNeg).toFixed(3)}`);
    const leaks = negatives.filter((n) => n.topScore >= RUNTIME_FLOOR);
    for (const l of leaks) console.log(`  ⚠ leaks the floor: ${l.c.id} (top=${l.topScore.toFixed(3)})  "${l.c.query.slice(0, 50)}"`);

    // Floor sweep — make the precision/recall tradeoff that justifies the floor legible.
    console.log("\nfloor sweep  (pos-survival = relevant hit clears floor · neg-reject = out-of-corpus stays below):");
    for (const f of [0.3, 0.35, 0.4, 0.45, 0.5]) {
      const posSurv = positives.filter((p) => p.rank > 0 && p.score > f).length / (positives.length || 1);
      const negRej = negatives.filter((n) => n.topScore < f).length / negatives.length;
      const mark = f === RUNTIME_FLOOR ? " ← runtime" : "";
      console.log(`  floor ${f.toFixed(2)}   pos-survival ${pct(posSurv).padStart(6)}   neg-reject ${pct(negRej).padStart(6)}${mark}`);
    }
  }

  const misses = positives.filter((x) => x.rank === 0 || x.rank > 10);
  if (misses.length) {
    console.log(`\nmisses / weak (rank 0 or >10):`);
    for (const { c, rank } of misses) console.log(`  ✗ ${c.id.padEnd(20)} rank=${rank || "—"}  "${c.query.slice(0, 60)}"`);
  } else {
    console.log("\nall positive cases retrieved within top-10 ✓");
  }
}

main();
