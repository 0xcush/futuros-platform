/**
 * Prebuild gate: no live platform dataset is older than two years.
 *
 * The rule set on 2026-09-09: nothing the product serves as a live dataset may
 * have its newest observation more than `MAX_OBSERVATION_AGE_DAYS` behind today.
 * `scripts/check-vintage.ts` already holds a ratchet over individual figures
 * inside `parameter-cache`; this gate asks the question that one structurally
 * cannot — **is a whole shipped feed stuck?** See `scripts/lib/freshness.ts` for
 * why those are opposite defects and why an exemption has to expire.
 *
 * The audit that produced this gate found exactly one of each:
 *   · `dependency/**` — 19 of 25 countries at trade-year 2023 because the
 *     2026-07-23 Comtrade bake died six countries in. Refreshed in the same PR.
 *   · the five Global Data Lab families — 2023 is GDL's own frontier (v10.2 is
 *     still its newest release). Declared, evidenced and dated for re-review.
 *
 *   bun run scripts/check-freshness.ts             # enforce (exit 1 on any failure)
 *   bun run scripts/check-freshness.ts --warn      # report only, never fail
 *   bun run scripts/check-freshness.ts --verbose   # + per-family detail
 *   bun run scripts/check-freshness.ts --json      # machine-readable report
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  FAMILIES,
  MAX_OBSERVATION_AGE_DAYS,
  type DatasetFamily,
  type FamilyMeasurement,
  type DatedUnit,
  type FamilyResult,
  ageInDays,
  collectObservationValues,
  judge,
  parseObservationDate,
} from "./lib/freshness";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const DATA = path.join(ROOT, "public", "data");

const argv = new Set(process.argv.slice(2));
const WARN_ONLY = argv.has("--warn");
const VERBOSE = argv.has("--verbose") || argv.has("-v");
const AS_JSON = argv.has("--json");

const now = new Date();

/** Every .json under a directory, or the single file itself. */
async function jsonFilesFor(family: DatasetFamily): Promise<string[]> {
  const target = path.join(DATA, family.path);
  let stat;
  try {
    stat = await fs.stat(target);
  } catch {
    return [];
  }
  if (stat.isFile()) return target.endsWith(".json") ? [target] : [];
  const out: string[] = [];
  const walk = async (dir: string) => {
    for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
      const p = path.join(dir, entry.name);
      if (entry.isDirectory()) await walk(p);
      else if (entry.name.endsWith(".json")) out.push(p);
    }
  };
  await walk(target);
  return out.sort();
}

async function measure(family: DatasetFamily): Promise<FamilyMeasurement> {
  const fields = new Set(family.observation_fields);
  const files = await jsonFilesFor(family);
  let newest: Date | null = null;
  let newestFile = "";
  let datedFiles = 0;
  const staleRecords: DatedUnit[] = [];

  for (const file of files) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(await fs.readFile(file, "utf8"));
    } catch {
      continue; // JSON shape is owned by other gates
    }
    // Each file's OWN frontier, so a family can be judged record by record.
    let fileNewest: Date | null = null;
    for (const raw of collectObservationValues(parsed, fields)) {
      const d = parseObservationDate(raw, now);
      if (d && (!fileNewest || d > fileNewest)) fileNewest = d;
    }
    if (!fileNewest) continue; // carries no observation at all — see DatasetFamily.grain
    datedFiles++;
    const age = ageInDays(fileNewest, now);
    if (age > MAX_OBSERVATION_AGE_DAYS) {
      staleRecords.push({ file: path.relative(ROOT, file), newest: fileNewest, ageDays: age });
    }
    if (!newest || fileNewest > newest) {
      newest = fileNewest;
      newestFile = file;
    }
  }

  staleRecords.sort((a, b) => a.ageDays - b.ageDays); // newest first, oldest last
  if (VERBOSE && newestFile) {
    console.log(`    ↳ frontier set by ${path.relative(ROOT, newestFile)}`);
  }
  return {
    family,
    files: files.length,
    datedFiles,
    newest,
    ageDays: newest ? ageInDays(newest, now) : null,
    staleRecords,
  };
}

const results: FamilyResult[] = [];
for (const family of FAMILIES) {
  if (VERBOSE) console.log(`  reading ${family.path}…`);
  results.push(judge(await measure(family), now));
}

if (AS_JSON) {
  console.log(
    JSON.stringify(
      {
        checked_at: now.toISOString(),
        max_observation_age_days: MAX_OBSERVATION_AGE_DAYS,
        families: results.map((r) => ({
          id: r.family.id,
          path: r.family.path,
          files: r.files,
          newest_observation: r.newest ? r.newest.toISOString().slice(0, 10) : null,
          age_days: r.ageDays,
          verdict: r.verdict,
          failing: r.failing,
          note: r.note,
          grain: r.family.grain,
          dated_files: r.datedFiles,
          stale_records:
            r.family.grain === "record"
              ? r.staleRecords.map((s) => ({ file: s.file, newest: s.newest.toISOString().slice(0, 10), age_days: s.ageDays }))
              : [],
          exemptions: r.family.exemptions ?? [],
        })),
      },
      null,
      2,
    ),
  );
}

const missing = results.filter((r) => r.files === 0);
const failing = results.filter((r) => r.failing);
const exempt = results.filter((r) => r.verdict === "exempt");
const fresh = results.filter((r) => r.verdict === "fresh");

if (!AS_JSON) {
  console.log(
    `check-freshness: ${results.length} live dataset families · rule = newest observation ` +
      `no more than ${MAX_OBSERVATION_AGE_DAYS} days old (${new Date(
        now.getTime() - MAX_OBSERVATION_AGE_DAYS * 86_400_000,
      )
        .toISOString()
        .slice(0, 10)} or newer)`,
  );

  const rows = [...results].sort((a, b) => (b.ageDays ?? Infinity) - (a.ageDays ?? Infinity));
  for (const r of rows) {
    const mark = r.failing ? "✗" : r.verdict === "exempt" ? "~" : "✓";
    const age = r.ageDays == null ? "  undated" : `${String(r.ageDays).padStart(6)}d`;
    console.log(`  ${mark} ${age}  ${r.family.id.padEnd(34)} ${r.note}`);
    if (VERBOSE && r.family.grain === "record" && r.staleRecords.length) {
      for (const s of r.staleRecords.slice(-12)) {
        console.log(`        ${s.newest.toISOString().slice(0, 10)}  ${String(s.ageDays).padStart(5)}d  ${s.file}`);
      }
    }
  }
  console.log(
    `\n  within the rule : ${fresh.length}\n` +
      `  source-frontier : ${exempt.length} (publisher has nothing newer; declared and dated)\n` +
      `  failing         : ${failing.length}`,
  );
}

if (missing.length) {
  console.error(
    `\n✗ check-freshness: ${missing.length} declared famil${missing.length === 1 ? "y is" : "ies are"} missing from public/data:`,
  );
  for (const r of missing) console.error(`  · ${r.family.id} → public/data/${r.family.path}`);
  console.error(
    "  Either the bake that writes it stopped running, or FAMILIES in\n" +
      "  scripts/lib/freshness.ts points at a path that no longer exists.",
  );
}

if (failing.length) {
  console.error(
    `\n✗ check-freshness: ${failing.length} famil${failing.length === 1 ? "y breaks" : "ies break"} the two-year rule.`,
  );
  for (const r of failing) {
    console.error(`  · ${r.family.id} [${r.verdict}] — ${r.note}`);
    for (const s of (r.unexplained.length ? r.unexplained : r.staleRecords).slice(-8)) {
      console.error(`      ${s.newest.toISOString().slice(0, 10)}  ${String(s.ageDays).padStart(5)}d  ${s.file}`);
    }
  }
  console.error(
    "\n  Fix one of three ways, in order of preference:\n" +
      "    1. re-run the bake/ingest that writes it, so the newest observation moves;\n" +
      "    2. replace the source with one that covers the same concept and is current;\n" +
      "    3. if the publisher itself has nothing newer, prove it and record a\n" +
      "       FrontierExemption in scripts/lib/freshness.ts — publisher, release,\n" +
      "       frontier year, evidence URL, the date you verified it and a review_by.\n" +
      "  Never invent a number to clear this gate.",
  );
}

if ((failing.length || missing.length) && !WARN_ONLY) process.exit(1);

if (!AS_JSON) {
  console.log(
    `\n✓ check-freshness: every live dataset family is inside the two-year rule ` +
      `or declared at its publisher's frontier` +
      (WARN_ONLY && (failing.length || missing.length) ? " (warn mode: never fails the build)" : ""),
  );
}
