// The committed instrument-delta docs are the honest artifact of this lane:
// every provision-level change must be reproducible from the committed raw
// snapshots, byte for byte. This pins `--check` green so plain `bun test`
// (which gates prebuild) fails the moment someone edits a raw snapshot without
// re-baking, or hand-edits a baked output — either would ship deltas that no
// longer trace to their source. The script is a CLI, so it is exercised as one
// (bun run, exit code + output), same as check-search-index.test.ts. Offline:
// the bake reads only committed files, no fetch.

import { test, expect } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { InstrumentDeltaDoc } from "../../src/types/allocator";

test("committed allocator deltas match a fresh bake of the committed snapshots", async () => {
  const p = Bun.spawn(
    ["bun", "run", "scripts/allocator/bake-allocator-deltas.ts", "--check"],
    {
      cwd: new URL("../..", import.meta.url).pathname,
      stdout: "pipe",
      stderr: "pipe",
    },
  );
  const [out, err, code] = await Promise.all([
    new Response(p.stdout).text(),
    new Response(p.stderr).text(),
    p.exited,
  ]);
  // On failure, surface the script's own diagnosis (which files drifted, or
  // which citation-validator issues aborted the bake) instead of a bare code.
  expect(`exit ${code}\n${out}${err}`).toContain(
    "bake-allocator-deltas --check: outputs up to date",
  );
  expect(code).toBe(0);
});

// Byte-for-byte reproducibility alone cannot catch a truncated chain: cap the
// history in the bake, re-bake, and `--check` is green again while the panel
// quietly under-reports. So the committed chain is pinned against the committed
// snapshot it is drawn from. Banxico's index once yielded 8 of its 38
// modificatory circulars, which the card rendered as "8 modificaciones
// registradas" for an instrument the authority itself lists as amended 38
// times. The count is stated as fact, so the chain must be the whole index.
test("the MEX amendment chain is the authority's whole index, not a truncation", () => {
  const root = new URL("../..", import.meta.url).pathname;
  const index = JSON.parse(
    readFileSync(
      join(root, "public/data/allocator/raw/BANXICO__circular-3-2012-index.json"),
      "utf8",
    ),
  ) as { documents: Array<{ label: string }> };
  const doc = JSON.parse(
    readFileSync(
      join(
        root,
        "public/data/allocator/instrument-deltas/delta-mex-banxico-circular-3-2012.json",
      ),
      "utf8",
    ),
  ) as InstrumentDeltaDoc;

  const amending = index.documents
    .map((d) => d.label)
    .filter((l) => l !== "Circular 3/2012");
  expect(amending.length).toBeGreaterThan(8);

  const history = doc.history ?? [];
  expect(history.map((h) => h.amending_act)).toEqual([...amending].reverse());

  // Oldest first, ending at the act we actually parsed to provision level.
  expect(history.at(-1)?.amending_act).toBe(doc.latest_delta?.amending_act);
  expect(history.at(-1)?.changes.length).toBe(doc.latest_delta?.changes.length);

  // The panel says how many of the recorded amendments carry parsed detail,
  // so that shortfall must be real rather than implied.
  const detailed = history.filter((h) => h.changes.length > 0).length;
  expect(detailed).toBeLessThan(history.length);
  expect(detailed).toBe(1);
});
