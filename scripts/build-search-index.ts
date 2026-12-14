#!/usr/bin/env bun
/**
 * build-search-index.ts — bake the semantic search index the chat's
 * search_corpus tool ranks against (public/data/search-index.json).
 *
 * Walks every searchable dataset in the registry (server/chat/datasets.ts) plus
 * the two rich free-text layers (parameter-cache narratives + signals), embeds
 * each record with Voyage (voyage-3-lite, 512-dim), unit-normalizes and
 * int8-quantizes the vectors, and writes them base64-packed (~1 byte/dim) so the
 * whole index is a ~1 MB file the serverless function loads once and caches.
 *
 * The runtime (server/chat/search.ts) shares EMBED_MODEL/embedTexts/quantize
 * from this same module pair, so index and query always use one model. Without
 * VOYAGE_API_KEY this no-ops (exit 0) — search_corpus then keyword-falls-back.
 *
 *   VOYAGE_API_KEY=... bun run scripts/build-search-index.ts
 */

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DATASETS } from "../server/chat/datasets.js";
import { EMBED_DIM, EMBED_MODEL, embedTexts, quantize } from "../server/chat/search.js";
import { contextualize, type ContextMaps } from "../server/chat/contextual.js";
import { collectDocs } from "./search-index-docs.js";

const ROOT = new URL("..", import.meta.url).pathname;
const DATA = join(ROOT, "public", "data");

const readJson = (rel: string): unknown => {
  try {
    return JSON.parse(readFileSync(join(DATA, rel), "utf8"));
  } catch {
    return null;
  }
};
const asArray = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? (v as Record<string, unknown>[]) : []);

/* ── 1. collect documents ─────────────────────────────────────────────── */

// Shared with check-search-index.ts so the staleness gate measures exactly what
// this bake would write (see search-index-docs.ts).
const docs = collectDocs();

console.log(`[search-index] collected ${docs.length} documents across the corpus`);

/* ── 1b. context maps (deterministic Contextual Retrieval) ────────────────
 * Resolve each doc's metadata to human labels so the embedded text carries
 * "Familia · País · Pilar" — fixes the recall failure where a record's text
 * doesn't name the country/topic it's about. No LLM needed for structured data. */
const geoRows = asArray(readJson("geographies.json"));
const paramRows = asArray(readJson("parameters.json"));
const ctxMaps: ContextMaps = {
  family: Object.fromEntries(DATASETS.map((d) => [d.id, String((d as { title_es?: string }).title_es ?? d.id)])),
  country: Object.fromEntries(geoRows.filter((g) => g.iso_code).map((g) => [String(g.iso_code).toUpperCase(), String(g.name_es ?? g.name_en ?? g.iso_code)])),
  parameter: Object.fromEntries(paramRows.filter((p) => p.slug).map((p) => [String(p.slug), String(p.name_es ?? p.slug)])),
};

/* ── 2. embed (Voyage) ────────────────────────────────────────────────── */

if (!process.env.VOYAGE_API_KEY) {
  console.log("[search-index] no VOYAGE_API_KEY — skipping (search_corpus stays on keyword fallback).");
  process.exit(0);
}

// Resume support: a checkpoint accumulates completed entries (keyed by doc id),
// so a rate-limited run can be re-run and pick up where it left off without
// re-spending tokens. Removed on full success.
const PARTIAL = join(DATA, ".search-index.partial.json");
const done = new Map<string, Record<string, unknown>>();
try {
  const prev = JSON.parse(readFileSync(PARTIAL, "utf8")) as { entries: Array<Record<string, unknown>> };
  for (const e of prev.entries) done.set(String(e.id), e);
  console.log(`[search-index] resuming — ${done.size} entries already embedded`);
} catch {
  /* no checkpoint yet */
}

const remaining = docs.filter((d) => !done.has(d.id));
console.log(`[search-index] ${remaining.length} of ${docs.length} documents to embed`);

// Small batches keep per-request tokens under Voyage's TPM ceiling (the tail of
// the corpus is token-heavy narratives); proactive pacing stays under the refill
// rate; many capped retries let the run self-heal through throttle windows
// without babysitting. Resumable checkpoint makes re-runs cheap regardless.
const BATCH = 16;
const PACE_MS = 5000;
const MAX_RETRY = 40;
const flush = () =>
  writeFileSync(PARTIAL, JSON.stringify({ entries: [...done.values()] }));

for (let i = 0; i < remaining.length; i += BATCH) {
  const batch = remaining.slice(i, i + BATCH);
  // Retry with capped backoff — embedTexts returns null on any error incl. 429s.
  const inputs = batch.map((d) => contextualize(d.text, d, ctxMaps));
  let vecs = await embedTexts(inputs, "document");
  for (let attempt = 1; !vecs && attempt <= MAX_RETRY; attempt++) {
    const wait = Math.min(60_000, 10_000 * attempt);
    console.log(`[search-index] batch failed (likely rate limit) — retry ${attempt}/${MAX_RETRY} in ${wait / 1000}s`);
    await new Promise((r) => setTimeout(r, wait));
    vecs = await embedTexts(inputs, "document");
  }
  if (!vecs) {
    flush();
    console.error(`[search-index] Voyage kept failing — checkpointed ${done.size} entries; re-run to resume.`);
    process.exit(1);
  }
  for (let j = 0; j < batch.length; j++) {
    const vec = vecs[j];
    if (!vec || !vec.length) continue;
    const d = batch[j];
    const i8 = Int8Array.from(quantize(vec));
    done.set(d.id, {
      id: d.id,
      dataset_id: d.dataset_id,
      ref: d.ref,
      title: d.title,
      snippet: d.snippet,
      ...(d.country ? { country: d.country } : {}),
      ...(d.parameter ? { parameter: d.parameter } : {}),
      v: Buffer.from(i8.buffer).toString("base64"),
    });
  }
  flush();
  process.stdout.write(`[search-index] embedded ${done.size}/${docs.length}\n`);
  await new Promise((r) => setTimeout(r, PACE_MS));
}

// Final file is lean (drop the resume-only `id`).
const entries = [...done.values()].map(({ id: _id, ...rest }) => rest);
writeFileSync(
  join(DATA, "search-index.json"),
  JSON.stringify({ model: EMBED_MODEL, dim: EMBED_DIM, quant: "int8-unit-b64", count: entries.length, entries }),
);
try {
  (await import("node:fs")).unlinkSync(PARTIAL);
} catch {
  /* ignore */
}
console.log(`[search-index] wrote ${entries.length} vectors → public/data/search-index.json`);
