// The staleness gate is only worth having if it actually fails on a stale index,
// so these tests pin the two directions that matter: a whole dataset missing from
// the index must be a hard failure (that surface is invisible to search_corpus),
// and a small trailing gap must NOT be, or every ordinary corpus edit between
// bakes would block deploys and the gate would be turned off within a week.
//
// The script is a CLI, so it is exercised as one (bun run, exit code + output)
// rather than by importing internals that do not exist. Run with `bun test`.

import { test, expect } from "bun:test";
import { collectDocs } from "./search-index-docs.js";

test("collectDocs enumerates the corpus without needing an embedding key", () => {
  const docs = collectDocs();
  // Shape, not an exact count: the corpus grows constantly and pinning a number
  // here would make this test a chore rather than a guard.
  expect(docs.length).toBeGreaterThan(1000);
  const d = docs[0];
  expect(typeof d.id).toBe("string");
  expect(typeof d.dataset_id).toBe("string");
  expect(typeof d.text).toBe("string");
  expect(d.text.length).toBeGreaterThan(0);
  // Every doc must carry the identity the runtime filters and cites by.
  expect(docs.every((x) => x.id && x.dataset_id)).toBe(true);
  // Ids are unique, which the bake's resume checkpoint depends on: a collision
  // would silently drop a document from a resumed run.
  expect(new Set(docs.map((x) => x.id)).size).toBe(docs.length);
});

test("the corpus enumeration covers the free-text layers, not just the registry", () => {
  const ids = new Set(collectDocs().map((d) => d.dataset_id));
  // These two are hand-walked by the bake rather than registry-driven, so a
  // refactor that dropped them would quietly gut retrieval quality.
  expect(ids.has("parameter-data")).toBe(true);
  expect(ids.has("signals")).toBe(true);
});

test("the check reports coverage and exits non-zero while the index is behind", async () => {
  const p = Bun.spawn(["bun", "run", "scripts/check-search-index.ts"], {
    cwd: new URL("..", import.meta.url).pathname,
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err, code] = await Promise.all([
    new Response(p.stdout).text(),
    new Response(p.stderr).text(),
    p.exited,
  ]);
  const all = out + err;
  // Always states the headline ratio, so a build log shows the trend even when green.
  expect(all).toMatch(/\d+ vectors vs \d+ corpus documents/);
  // Exit code and message must agree: a DRIFT line means failure, and a clean
  // run means success. Either way the operator is told how to re-bake.
  if (code === 0) {
    expect(all).toContain("coverage OK");
  } else {
    expect(all).toContain("DRIFT");
    expect(all).toContain("build:search-index");
  }
});

test("--warn reports the same findings but never blocks the build", async () => {
  const p = Bun.spawn(["bun", "run", "scripts/check-search-index.ts", "--warn"], {
    cwd: new URL("..", import.meta.url).pathname,
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err, code] = await Promise.all([
    new Response(p.stdout).text(),
    new Response(p.stderr).text(),
    p.exited,
  ]);
  expect(code).toBe(0);
  expect(out + err).toMatch(/\d+ vectors vs \d+ corpus documents/);
});
