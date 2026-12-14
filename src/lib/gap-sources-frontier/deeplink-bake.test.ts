/**
 * Every frontier-indicators row with a citation_id must republish the registry
 * deep link (deepLinkFor), not a stale adapter / param-cache URL.
 */
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { deepLinkFor } from "../source-registry";

const FI_DIR = join(import.meta.dir, "../../../public/data/frontier-indicators");

/**
 * Exceptions where source_url / embedded citation url may differ from
 * deepLinkFor. Keep this list tiny; each entry needs a reason.
 * (Currently empty — OpenAlex and other query-API sources must match.)
 */
const ALLOWED_MISMATCHES: ReadonlyArray<{ citation_id: string; reason: string }> = [];

const allowed = new Set(ALLOWED_MISMATCHES.map((e) => e.citation_id));

interface FiDoc {
  iso3?: string;
  indicators?: Array<{
    id?: string;
    citation_id?: string | null;
    source_url?: string | null;
  }>;
  citations?: Array<{ id?: string; url?: string }>;
}

describe("frontier-indicators deepLinkFor equality", () => {
  const files = readdirSync(FI_DIR).filter((f) => f.endsWith(".json") && f !== "_index.json");

  test("every cited row's source_url equals deepLinkFor(citation_id)", () => {
    const mismatches: string[] = [];
    for (const f of files) {
      const doc = JSON.parse(readFileSync(join(FI_DIR, f), "utf8")) as FiDoc;
      for (const row of doc.indicators ?? []) {
        const cid = row.citation_id;
        if (!cid) continue;
        if (allowed.has(cid)) continue;
        let expected: string;
        try {
          expected = deepLinkFor(cid);
        } catch (e) {
          mismatches.push(`${f} ${row.id} ${cid}: deepLinkFor threw ${e}`);
          continue;
        }
        if (row.source_url !== expected) {
          mismatches.push(
            `${f} ${row.id} ${cid}:\n  source_url=${row.source_url}\n  deepLink=${expected}`,
          );
        }
      }
    }
    expect(mismatches).toEqual([]);
  });

  test("every embedded citation.url equals deepLinkFor(id)", () => {
    const mismatches: string[] = [];
    for (const f of files) {
      const doc = JSON.parse(readFileSync(join(FI_DIR, f), "utf8")) as FiDoc;
      for (const c of doc.citations ?? []) {
        const id = c.id;
        if (!id) continue;
        if (allowed.has(id)) continue;
        let expected: string;
        try {
          expected = deepLinkFor(id);
        } catch (e) {
          mismatches.push(`${f} ${id}: deepLinkFor threw ${e}`);
          continue;
        }
        if (c.url !== expected) {
          mismatches.push(`${f} ${id}:\n  cite.url=${c.url}\n  deepLink=${expected}`);
        }
      }
    }
    expect(mismatches).toEqual([]);
  });

  test("ALLOWED_MISMATCHES stays a handful", () => {
    expect(ALLOWED_MISMATCHES.length).toBeLessThanOrEqual(8);
  });
});
