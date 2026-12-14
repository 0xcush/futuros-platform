// The whole point of the merge-preserving refresh is that a bake rerun must not
// eat records other pipelines appended to citations.json (regulation, cases,
// WEO, orphan registrations). The old overwrite dropped ~3,000 of ~6,855 live
// records, so these tests pin the merge semantics against a small temp fixture:
// foreign-prefix records survive reruns, own-prefix records stay authoritative
// (stale ones are replaced), and the first-bake path with no existing file
// still works. Run with `bun test`.

import { test, expect, beforeEach, afterEach } from "bun:test";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { citationPrefix, refreshCitations } from "./refresh-citations";

let out: string;

beforeEach(async () => {
  out = await fs.mkdtemp(path.join(os.tmpdir(), "refresh-citations-"));
  // Minimal own-layer fixture: one parameter-cache cell + one pulse brief.
  // Own prefixes for the run are therefore "wb" and "pulsebrief".
  await fs.mkdir(path.join(out, "parameter-cache"), { recursive: true });
  await fs.mkdir(path.join(out, "pulse", "brief"), { recursive: true });
  await fs.writeFile(
    path.join(out, "parameter-cache", "educacion__ARG.json"),
    JSON.stringify({
      payload: {
        citations: [
          { id: "wb-SE.XPD.TOTL-ARG", source: "World Bank", title: "Education spend" },
        ],
      },
    }),
  );
  await fs.writeFile(
    path.join(out, "pulse", "brief", "educacion.json"),
    JSON.stringify({ citations: ["pulsebrief-educacion-2026w31"] }),
  );
});

afterEach(async () => {
  await fs.rm(out, { recursive: true, force: true });
});

async function readCitations(): Promise<Map<string, any>> {
  const rows = JSON.parse(await fs.readFile(path.join(out, "citations.json"), "utf8"));
  return new Map(rows.map((r: any) => [r.id, r]));
}

test("citationPrefix takes the segment before the first dash", () => {
  expect(citationPrefix("wb-NY.GDP.MKTP.CD-ARG")).toBe("wb");
  expect(citationPrefix("reg-BRA-pl2338")).toBe("reg");
  // No dash: the whole id is its own prefix, so it can never collide with a
  // dashed own-layer prefix by accident.
  expect(citationPrefix("event")).toBe("event");
});

test("first bake with no existing citations.json writes the aggregation", async () => {
  const n = await refreshCitations(out);
  const rows = await readCitations();
  expect(n).toBe(2);
  expect(rows.has("wb-SE.XPD.TOTL-ARG")).toBe(true);
  expect(rows.has("pulsebrief-educacion-2026w31")).toBe(true);
});

test("foreign-prefix records survive a rerun; own-prefix stale records are replaced", async () => {
  // Simulate what the other pipelines leave behind between bakes: foreign
  // layers plus a stale record under an own prefix ("wb") that the current
  // aggregation no longer produces.
  const foreign = [
    { id: "reg-BRA-pl2338", source: "Senado Federal", title: "PL 2338/2023" },
    { id: "case-URY-ceibal", source: "Plan Ceibal", title: "Caso Ceibal" },
    { id: "weo-2026apr-NGDP_RPCH-ARG", source: "IMF WEO", title: "Real GDP growth" },
    { id: "cepal-poverty-SLV", source: "CEPALSTAT", title: "Pobreza" },
  ];
  const staleOwn = { id: "wb-OLD.RETIRED-XXX", source: "World Bank", title: "Retired series" };
  await fs.writeFile(
    path.join(out, "citations.json"),
    JSON.stringify([...foreign, staleOwn]),
  );

  const n = await refreshCitations(out);
  const rows = await readCitations();

  // Every foreign-prefix record survived, verbatim.
  for (const rec of foreign) {
    expect(rows.get(rec.id)).toEqual(rec);
  }
  // Own layers stay authoritative for their prefixes: the stale wb record is gone.
  expect(rows.has("wb-OLD.RETIRED-XXX")).toBe(false);
  // Fresh aggregation is present, and the count matches what was written.
  expect(rows.has("wb-SE.XPD.TOTL-ARG")).toBe(true);
  expect(rows.has("pulsebrief-educacion-2026w31")).toBe(true);
  expect(n).toBe(rows.size);

  // A second rerun is a fixed point: nothing further is dropped or added.
  const n2 = await refreshCitations(out);
  const rows2 = await readCitations();
  expect(n2).toBe(n);
  expect([...rows2.keys()].sort()).toEqual([...rows.keys()].sort());
});

test("own-layer record wins over an existing record with the same id", async () => {
  await fs.writeFile(
    path.join(out, "citations.json"),
    JSON.stringify([
      { id: "wb-SE.XPD.TOTL-ARG", source: "Stale source", title: "Stale title" },
    ]),
  );
  await refreshCitations(out);
  const rows = await readCitations();
  expect(rows.get("wb-SE.XPD.TOTL-ARG")?.source).toBe("World Bank");
});

test("a run that aggregates nothing preserves the file instead of wiping it", async () => {
  // Kill the own layers: with nothing aggregated there are no own prefixes,
  // so every existing record must come through untouched.
  await fs.rm(path.join(out, "parameter-cache"), { recursive: true });
  await fs.mkdir(path.join(out, "parameter-cache"));
  await fs.rm(path.join(out, "pulse", "brief"), { recursive: true });
  const existing = [
    { id: "reg-BRA-pl2338", source: "Senado Federal", title: "PL 2338/2023" },
    { id: "wb-SE.XPD.TOTL-ARG", source: "World Bank", title: "Education spend" },
  ];
  await fs.writeFile(path.join(out, "citations.json"), JSON.stringify(existing));

  const n = await refreshCitations(out);
  const rows = await readCitations();
  expect(n).toBe(2);
  for (const rec of existing) expect(rows.get(rec.id)).toEqual(rec);
});
