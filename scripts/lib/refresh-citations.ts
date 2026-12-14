/**
 * refresh-citations.ts: merge-preserving citations.json aggregation.
 *
 * WHY THIS EXISTS (2026-08-05)
 * ---------------------------------------------------------------------------
 * bake-all's citations refresh used to rebuild citations.json from scratch out
 * of the five layers it walks itself (parameter-cache, pulse briefs, frontier
 * indicators, contradictions, forecasts) and then overwrite the file. But
 * citations.json is shared: other pipelines append records it never re-reads,
 * among them regulation instruments, per-country cases, IMF WEO relinks, and
 * the orphan registrations from register-orphan-citations.mjs. A full bake
 * therefore silently dropped ~3,000 of ~6,855 records (cepal-, heritage-,
 * ilo-, rsf-, vdem-, ...), breaking every [[cite:ID]] chip pointing at them.
 *
 * The refresh now merges instead of overwriting: it stays authoritative for
 * the id prefixes its own layers actually produced in this run (stale records
 * under those prefixes are still replaced), and preserves every existing
 * record under any other prefix untouched. Extracted from bake-all.ts so the
 * merge semantics are testable against a small fixture directory without
 * importing the whole orchestrator.
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_OUT = path.resolve(__dirname, "..", "..", "public", "data");

/** Layer key of a citation id: the segment before the first "-" ("wb-NY.GDP-ARG" -> "wb"). */
export function citationPrefix(id: string): string {
  const dash = id.indexOf("-");
  return dash === -1 ? id : id.slice(0, dash);
}

export async function refreshCitations(out: string = DEFAULT_OUT): Promise<number> {
  // Re-aggregate citations across parameter-cache + pulse brief outputs.
  const cacheDir = path.join(out, "parameter-cache");
  const briefDir = path.join(out, "pulse", "brief");
  const acc = new Map<string, any>();

  for (const f of await fs.readdir(cacheDir)) {
    if (!f.endsWith(".json")) continue;
    const env = JSON.parse(await fs.readFile(path.join(cacheDir, f), "utf8"));
    for (const c of env.payload?.citations ?? []) if (c?.id && !acc.has(c.id)) acc.set(c.id, c);
  }
  for (const f of (await fs.readdir(briefDir).catch(() => []))) {
    if (!f.endsWith(".json")) continue;
    const env = JSON.parse(await fs.readFile(path.join(briefDir, f), "utf8"));
    for (const cid of (env.citations ?? []) as string[]) {
      if (!acc.has(cid)) acc.set(cid, { id: cid, source: "Pulse brief", title: cid, retrieved_at: new Date().toISOString() });
    }
  }

  // Pull frontier + contradiction + forecast citations into the acc.
  // Since the 2026-08-23 frontier rewrite the index carries its own regional
  // (LATAM) roll-up under `regional.citations`; it used to carry none, which is
  // why this block read the file and then discarded it. Those ids also appear in
  // the LATAM parameter-cache cells, so this is belt-and-braces rather than the
  // only route — but a layer that ships citations must have them aggregated.
  try {
    const frontierIdx = JSON.parse(await fs.readFile(path.join(out, "frontier-indicators", "_index.json"), "utf8"));
    for (const c of frontierIdx?.regional?.citations ?? []) if (c?.id && !acc.has(c.id)) acc.set(c.id, c);
    for (const f of await fs.readdir(path.join(out, "frontier-indicators"))) {
      if (!f.endsWith(".json") || f === "_index.json") continue;
      const j = JSON.parse(await fs.readFile(path.join(out, "frontier-indicators", f), "utf8"));
      for (const c of j.citations ?? []) if (c?.id && !acc.has(c.id)) acc.set(c.id, c);
    }
  } catch { /* ignore */ }

  try {
    const contra = JSON.parse(await fs.readFile(path.join(out, "pulse", "contradictions.json"), "utf8"));
    for (const e of contra.entries ?? []) {
      for (const c of [e.claim_a, e.claim_b]) {
        if (c?.cite_id && !acc.has(c.cite_id)) {
          acc.set(c.cite_id, { id: c.cite_id, source: c.source, title: c.text, retrieved_at: new Date().toISOString(), date: c.date });
        }
      }
    }
  } catch { /* ignore */ }

  try {
    const fc = JSON.parse(await fs.readFile(path.join(out, "pulse", "forecasts.json"), "utf8"));
    for (const f of fc.forecasts ?? []) {
      for (const cid of f.citations ?? []) {
        if (!acc.has(cid)) acc.set(cid, { id: cid, source: "Forecast input", title: cid, retrieved_at: new Date().toISOString() });
      }
    }
  } catch { /* ignore */ }

  // Merge-preserve: citations.json also carries records from layers this
  // function never aggregates (regulation, cases, WEO, orphan registrations).
  // Keep every existing record whose id prefix this run did not produce;
  // records under our own prefixes are replaced by the fresh aggregation.
  const outFile = path.join(out, "citations.json");
  const ownPrefixes = new Set(Array.from(acc.keys(), citationPrefix));
  try {
    const existing = JSON.parse(await fs.readFile(outFile, "utf8"));
    for (const rec of Array.isArray(existing) ? existing : []) {
      if (!rec?.id || acc.has(rec.id)) continue;
      if (!ownPrefixes.has(citationPrefix(rec.id))) acc.set(rec.id, rec);
    }
  } catch { /* first bake: no citations.json yet */ }

  await fs.writeFile(outFile, JSON.stringify(Array.from(acc.values()), null, 2));
  return acc.size;
}
