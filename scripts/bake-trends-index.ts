/**
 * Bake public/data/trends/_index.json — the manifest of which (eje, country)
 * historical series actually exist on disk.
 *
 * Why a manifest: the client bundles all 250 tuples in one pass
 * (`src/lib/trends-bundle.ts`), but only 239 files exist. The World Bank has no
 * series for `GB.XPD.RSDV.GD.ZS` in BLZ/DOM/GUY/HTI/JAM/SUR and none for
 * `SI.POV.GINI` in CUB/GUY/HTI/SUR/TTO, so `scripts/fetch-trends.ts` correctly
 * writes nothing for those eleven and logs them to `state/NEEDS_DATA_D.md`.
 * Without a manifest the client asked for them anyway: 11 console 404s per
 * loader, 22 per session — audit finding X-3. Inventing the missing files would
 * mean inventing the data, so the manifest is the honest fix.
 *
 * `missing` is carried in the file, not only in the gap report, so any consumer
 * (or a future coverage gate) can see the hole as data rather than infer it from
 * an absence.
 *
 * Usage:
 *   bun run scripts/bake-trends-index.ts
 *   bun run scripts/bake-trends-index.ts --check   # exit 1 if the file is stale
 *
 * Run it after `scripts/fetch-trends.ts`; the two together keep the manifest and
 * the directory in step.
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { COUNTRIES } from "../src/data/geographies.ts";
import { PARAMETER_SLUGS } from "../src/shared/index.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const TRENDS_DIR = path.join(ROOT, "public", "data", "trends");
const INDEX_PATH = path.join(TRENDS_DIR, "_index.json");

interface TrendsManifest {
  generated_at: string;
  files: string[];
  missing: { parameter: string; iso3: string }[];
}

async function build(): Promise<TrendsManifest> {
  const entries = await fs.readdir(TRENDS_DIR);
  const onDisk = new Set(
    entries
      .filter((f) => f.endsWith(".json") && !f.startsWith("_"))
      .map((f) => f.slice(0, -".json".length)),
  );

  const files: string[] = [];
  const missing: { parameter: string; iso3: string }[] = [];
  for (const parameter of PARAMETER_SLUGS) {
    for (const { iso3 } of COUNTRIES) {
      const key = `${parameter}__${iso3}`;
      if (onDisk.has(key)) files.push(key);
      else missing.push({ parameter, iso3 });
      onDisk.delete(key);
    }
  }

  // Anything left is a file outside the canonical roster × eje grid — a stale
  // slug or a retired country. Surface it loudly rather than shipping a manifest
  // that quietly omits a file the client would then never request.
  for (const orphan of onDisk) {
    console.warn(`  ! ${orphan}.json is not a (eje, country) tuple in the canonical grid`);
  }

  return { generated_at: new Date().toISOString(), files, missing };
}

const manifest = await build();
const serialized = JSON.stringify(manifest, null, 2) + "\n";

if (process.argv.includes("--check")) {
  let current: TrendsManifest | null = null;
  try {
    current = JSON.parse(await fs.readFile(INDEX_PATH, "utf8")) as TrendsManifest;
  } catch {
    console.error("trends _index.json is missing — run `bun run scripts/bake-trends-index.ts`");
    process.exit(1);
  }
  // generated_at moves every run; only the content decides staleness.
  const same =
    JSON.stringify(current.files) === JSON.stringify(manifest.files) &&
    JSON.stringify(current.missing) === JSON.stringify(manifest.missing);
  if (!same) {
    console.error(
      `trends _index.json is stale: ${manifest.files.length} files on disk vs ${current.files?.length ?? 0} in the manifest`,
    );
    process.exit(1);
  }
  console.log(`trends _index.json is current — ${manifest.files.length} series, ${manifest.missing.length} gaps`);
} else {
  await fs.writeFile(INDEX_PATH, serialized, "utf8");
  console.log(
    `wrote ${path.relative(ROOT, INDEX_PATH)} — ${manifest.files.length} series, ${manifest.missing.length} gaps`,
  );
  for (const m of manifest.missing) console.log(`  – ${m.parameter} · ${m.iso3}`);
}
