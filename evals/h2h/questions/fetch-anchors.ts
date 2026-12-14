// Fetch the borrowed benchmarks, draw the anchor sets, write them into seed.json.
//
// This is the ONLY networked half of the anchor pipeline; every decision about
// which rows become items lives in `sample-anchors.ts`, which is pure and
// tested. Splitting them is what lets a referee re-run the draw offline against
// their own copy of the datasets.
//
// Rows come from the HuggingFace datasets-server `/rows` endpoint rather than
// from the parquet files, deliberately: it needs no credentials, no account and
// no parquet reader, so the fetch reproduces with `curl` alone. It is capped at
// 100 rows per request, hence the paging.
//
// Usage:
//   bun evals/h2h/questions/fetch-anchors.ts            # fetch, draw, report — no write
//   bun evals/h2h/questions/fetch-anchors.ts --write    # also write seed.json
//
// Downloaded rows are cached (ANCHOR_CACHE_DIR, default $TMPDIR/futuros-anchor-cache)
// so a re-draw costs nothing. The cache is keyed by dataset+revision: a dataset
// that moves gets re-fetched rather than silently reusing stale rows.

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AnchorItem, QuestionSet } from "../types.js";
import { ANCHOR_PLAN, drawAnchors, type AnchorSource, type DrawReport } from "./sample-anchors.js";

const SEED_PATH = "evals/h2h/questions/seed.json";
const PAGE = 100; // datasets-server hard cap
// The endpoint rate-limits anonymous callers hard. Two in flight with a small
// pause finishes ~450 pages without a single 429; six did not.
const CONCURRENCY = 2;
const PAUSE_MS = 120;
const CACHE_DIR = process.env.ANCHOR_CACHE_DIR ?? join(tmpdir(), "futuros-anchor-cache");

interface RowsResponse {
  num_rows_total: number;
  rows: { row_idx: number; row: Record<string, unknown>; truncated_cells: string[] }[];
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

async function getJson(url: string, attempt = 0): Promise<RowsResponse> {
  const res = await fetch(url);
  if (res.ok) return (await res.json()) as RowsResponse;
  // 429/5xx are transport; anything else is a real answer and must not be retried
  // into looking like success.
  if ((res.status === 429 || res.status >= 500) && attempt < 8) {
    const retryAfter = Number(res.headers.get("retry-after"));
    await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 2000 * 2 ** attempt);
    return getJson(url, attempt + 1);
  }
  throw new Error(`GET ${url} → ${res.status} ${res.statusText}`);
}

function rowsUrl(src: AnchorSource<unknown>, offset: number, length: number): string {
  const q = new URLSearchParams({
    dataset: src.dataset,
    config: src.config,
    split: src.split,
    offset: String(offset),
    length: String(length),
  });
  return `https://datasets-server.huggingface.co/rows?${q}`;
}

/** Every row of one split, in the server's order. Order does not matter to the
 *  draw — the sampler sorts by content hash — but completeness does: a partial
 *  pool would be a different pool, so a short read throws. */
async function fetchAllRows(src: AnchorSource<unknown>): Promise<Record<string, unknown>[]> {
  await mkdir(CACHE_DIR, { recursive: true });
  const cache = join(CACHE_DIR, `${src.dataset.replace(/\//g, "__")}@${src.revision}.json`);
  if (existsSync(cache)) {
    const cached = JSON.parse(await readFile(cache, "utf8")) as Record<string, unknown>[];
    console.log(`  ${src.dataset}: ${cached.length} rows from cache`);
    return cached;
  }

  const head = await getJson(rowsUrl(src, 0, 1));
  const total = head.num_rows_total;
  const offsets: number[] = [];
  for (let o = 0; o < total; o += PAGE) offsets.push(o);

  // Pages are cached individually: the endpoint rate-limits, and losing 100
  // completed pages to one 429 on page 101 makes the fetch unreproducible in
  // practice even though it is reproducible in principle.
  const pageDir = join(CACHE_DIR, `${src.dataset.replace(/\//g, "__")}@${src.revision}`);
  await mkdir(pageDir, { recursive: true });

  const pages: (Record<string, unknown>[] | undefined)[] = new Array(offsets.length);
  let next = 0;
  let done = 0;
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      for (;;) {
        const i = next++;
        if (i >= offsets.length) return;
        const pageFile = join(pageDir, `p${offsets[i]}.json`);
        if (existsSync(pageFile)) {
          pages[i] = JSON.parse(await readFile(pageFile, "utf8")) as Record<string, unknown>[];
        } else {
          const res = await getJson(rowsUrl(src, offsets[i], Math.min(PAGE, total - offsets[i])));
          const truncated = res.rows.filter((r) => r.truncated_cells.length > 0);
          if (truncated.length) {
            // A truncated cell is silently different text; it would poison both
            // the item and its content hash.
            throw new Error(
              `${src.dataset}: ${truncated.length} truncated cells at offset ${offsets[i]} — refusing to build items from clipped text`,
            );
          }
          const page = res.rows.map((r) => r.row);
          await writeFile(pageFile, JSON.stringify(page), "utf8");
          pages[i] = page;
          await sleep(PAUSE_MS);
        }
        done++;
        if (done % 25 === 0 || done === offsets.length) {
          console.log(`  ${src.dataset}: ${done}/${offsets.length} pages`);
        }
      }
    }),
  );

  const rows = pages.flatMap((p) => p ?? []);
  if (rows.length !== total) {
    throw new Error(`${src.dataset}: fetched ${rows.length} rows, server reported ${total}`);
  }
  await writeFile(cache, JSON.stringify(rows), "utf8");
  return rows;
}

async function main(): Promise<void> {
  const write = process.argv.includes("--write");
  const set = JSON.parse(await readFile(SEED_PATH, "utf8")) as QuestionSet;
  console.log(`master seed ${set.seed} (from ${SEED_PATH})`);

  const anchors: AnchorItem[] = [];
  const reports: DrawReport[] = [];
  for (const plan of ANCHOR_PLAN) {
    const source = plan.source as unknown as AnchorSource<unknown>;
    console.log(`\n${source.dataset}@${source.revision} → ${plan.n} ${source.dimension} items`);
    const rows = await fetchAllRows(source);
    const { items, report } = drawAnchors(rows, source, plan.n, set.seed);
    anchors.push(...items);
    reports.push(report);
  }

  console.log("\n─── draw report ───");
  for (const r of reports) {
    console.log(
      `  ${r.dataset}: supplied ${r.supplied}, eligible ${r.eligible}, ` +
        `dupes collapsed ${r.duplicatesCollapsed}, conflicts dropped ${r.conflictsDropped}, ` +
        `pool ${r.pool}, drawn ${r.drawn}`,
    );
  }
  const byDim = anchors.reduce<Record<string, number>>((a, i) => {
    a[i.dimension] = (a[i.dimension] ?? 0) + 1;
    return a;
  }, {});
  console.log(`  totals: ${JSON.stringify(byDim)}, ${anchors.length} anchors`);

  const ids = new Set(anchors.map((a) => a.id));
  if (ids.size !== anchors.length) throw new Error("duplicate anchor ids across sources");
  for (const t of set.jobTasks) {
    if (ids.has(t.id)) throw new Error(`anchor id collides with jobTask id ${t.id}`);
  }

  if (!write) {
    console.log(`\nDRY RUN — pass --write to update ${SEED_PATH}`);
    return;
  }
  // Rebuild in the file's own key order; seed.json is serialised at indent 1
  // with no trailing newline, and a reformat would be a spurious diff on 160
  // untouched job-tasks.
  const out = { version: set.version, seed: set.seed, anchors, jobTasks: set.jobTasks };
  await writeFile(SEED_PATH, JSON.stringify(out, null, 1), "utf8");
  console.log(`\nwrote ${anchors.length} anchors to ${SEED_PATH}`);
}

if (import.meta.main) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
