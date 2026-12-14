/**
 * Bake `state/shadows/*.json` (computed per daemon tick) into
 * `public/data/shadows/` so the personas surfaces can show
 * readiness, mandate clock, top blocker, and freshness.
 *
 * Idempotent. Run as part of bake-all.
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const REPO = path.resolve(ROOT, "..");
const SRC = path.join(REPO, "state", "shadows");
const OUT = path.join(ROOT, "public", "data", "shadows");

export interface ShadowEntry {
  slug: string;
  name: string;
  country: string;
  layer: 1 | 2 | 3;
  readiness: number;
  top_blocker: string | null;
  blockers: { reason: string; delta: number }[];
  boosts: { reason: string; delta: number }[];
  red_flags: string[];
  mandate_days_left: number | null;
  days_since_update: number | null;
  active_hooks: string[];
  posture_volatility: number;
  relationship_status: string;
  role: string;
  institution: string;
  computed_at: string;
}

export async function bakeShadows() {
  await fs.mkdir(OUT, { recursive: true });
  const files = (await fs.readdir(SRC).catch(() => []))
    .filter((f) => f.endsWith(".json") && !f.startsWith("_"));

  const entries: ShadowEntry[] = [];
  for (const f of files) {
    const raw = await fs.readFile(path.join(SRC, f), "utf8");
    try {
      const j = JSON.parse(raw) as ShadowEntry;
      entries.push(j);
      await fs.writeFile(path.join(OUT, f), JSON.stringify(j, null, 2));
    } catch (e) {
      console.warn(`[bake-shadows] skip ${f}: ${(e as Error).message}`);
    }
  }

  entries.sort((a, b) => b.readiness - a.readiness);

  const idx = {
    count: entries.length,
    generated_at: new Date().toISOString(),
    entries: entries.map((e) => ({
      slug: e.slug,
      name: e.name,
      country: e.country,
      layer: e.layer,
      readiness: e.readiness,
      top_blocker: e.top_blocker,
      mandate_days_left: e.mandate_days_left,
      days_since_update: e.days_since_update,
      relationship_status: e.relationship_status,
      computed_at: e.computed_at,
    })),
  };
  await fs.writeFile(path.join(OUT, "_index.json"), JSON.stringify(idx, null, 2));

  console.log(`[bake-shadows] wrote ${entries.length} shadow files + _index.json`);
  return { written: entries.length };
}

if (import.meta.main) {
  bakeShadows().catch((e) => {
    console.error("[bake-shadows] failed:", e);
    process.exit(1);
  });
}
