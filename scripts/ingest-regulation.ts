/**
 * ingest-regulation.ts — pull REAL records from external CC-BY legal databases
 * into public/data/regulation-raw/, to be folded into the matrix by
 * scripts/bake-regulation.ts.
 *
 * Time-boxed + failure-isolated: each adapter is wrapped so a flaky/down API
 * yields zero records rather than a crash. NEVER fabricates data — every record
 * carries a real source url (honesty contract, CLAUDE.md).
 *
 * Usage:
 *   bun run scripts/ingest-regulation.ts        # ingest then remember to bake
 *   bun run scripts/ingest-regulation.ts && bun run scripts/bake-regulation.ts
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { fetchConstituteRecords, fetchClimateLawsRecords, type RawRegRecord } from "./sources/regulation";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const RAW_DIR = path.join(ROOT, "public", "data", "regulation-raw");

/** Run one adapter under a try/catch so one source failing can't block others. */
async function safe(name: string, fn: () => Promise<RawRegRecord[]>): Promise<RawRegRecord[]> {
  try {
    return await fn();
  } catch (e) {
    console.warn(`[ingest:${name}] failed (${(e as Error).message}) — skipping`);
    return [];
  }
}

async function main() {
  await fs.mkdir(RAW_DIR, { recursive: true });

  const sources: { name: string; file: string; fn: () => Promise<RawRegRecord[]> }[] = [
    { name: "CONSTITUTE", file: "CONSTITUTE.json", fn: fetchConstituteRecords },
    { name: "CLIMATE_LAWS", file: "CLIMATE_LAWS.json", fn: fetchClimateLawsRecords },
  ];

  for (const s of sources) {
    const recs = await safe(s.name.toLowerCase(), s.fn);
    // Only persist records that carry a real source url (honesty gate).
    const clean = recs.filter((r) => r.url && r.url.startsWith("http"));
    // Country-drop guard. `clean.length > 0` only catches a TOTAL upstream
    // failure, never a per-country disappearance — and those happen: on
    // 2026-07-30 Colombia was absent from the entire Constitute ?lang=en
    // catalogue, so an unguarded write would have silently deleted COL's two
    // constitutional instruments while reporting success. Refuse any write that
    // covers fewer countries than what is already on disk.
    const outPath = path.join(RAW_DIR, s.file);
    let priorIsos = new Set<string>();
    try {
      const prior: RawRegRecord[] = JSON.parse(await fs.readFile(outPath, "utf8"));
      priorIsos = new Set(prior.map((r) => r.iso3).filter(Boolean));
    } catch {/* first run — nothing to protect */}
    const nextIsos = new Set(clean.map((r) => r.iso3).filter(Boolean));
    const lost = [...priorIsos].filter((iso) => !nextIsos.has(iso));

    if (!clean.length) {
      console.log(`[ingest] ${s.name} returned 0 usable records — leaving existing raw untouched, ship not blocked`);
    } else if (lost.length) {
      console.warn(
        `[ingest] REFUSING to write ${s.name}: ${lost.length} country/countries would be DELETED ` +
        `(${lost.sort().join(", ")}). Prior ${priorIsos.size} ISO3, incoming ${nextIsos.size}. ` +
        `Existing raw left untouched. Investigate the upstream before forcing this through.`,
      );
    } else {
      await fs.writeFile(outPath, JSON.stringify(clean, null, 2) + "\n");
      console.log(`[ingest] wrote ${clean.length} ${s.name} records (${nextIsos.size} countries) → regulation-raw/${s.file}`);
    }
  }

  console.log("[ingest] done. Run: bun run scripts/bake-regulation.ts to fold into the matrix.");
}

main().catch((e) => { console.error("[ingest] fatal:", e); process.exit(1); });
