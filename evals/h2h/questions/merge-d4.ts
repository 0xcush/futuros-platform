// evals/h2h/questions/merge-d4.ts
/**
 * Merge the re-authored D4 item set into `seed.json`.
 *
 * D4 failed the prereg §5.1 R1 arm-A difficulty floor (2/9 = 22.2% against a
 * 40% floor), so R1 requires those items be REJECTED and re-authored. This
 * script performs that swap and nothing else.
 *
 * SCOPE — what it replaces, and what it must never touch:
 *   - REPLACED: every `jobTasks` entry with `dimension === "D4"` and
 *     `homeTurfSlice === false`. Those 35 entries are the D4 aggregate that
 *     failed R1, and prereg §3 fixes that aggregate at n=30.
 *   - PRESERVED: D4 entries with `homeTurfSlice === true`. Home-turf items are
 *     "removed from the D3 and D4 aggregates and scored only under D2"
 *     (prereg §5.1 / §3), so they are NOT part of the failing set and are not
 *     re-authored here. Replacing them would silently delete the D2 home-turf
 *     slice.
 *   - PRESERVED, byte-identical: `anchors`, every D3 and D6 entry, `version`,
 *     `seed`, and the relative order of all of the above.
 *
 * The replacements are spliced in at the index of the FIRST removed entry, so
 * the surrounding array order is untouched and the diff stays local.
 *
 * `mergeD4` is a pure function over parsed values precisely so it can be tested
 * without reading `seed.json` — that file is under concurrent edit by the
 * anchor-sampling lane, and a test that read it would be flaky for reasons
 * unrelated to this merge.
 */
import { readFile, writeFile } from "node:fs/promises";
import type { JobTask, QuestionSet } from "../types.js";

export const DEFAULT_SEED = "evals/h2h/questions/seed.json";
export const DEFAULT_REPLACEMENT = "evals/h2h/questions/d4-reauthored.json";

/** The entries this merge is allowed to remove. */
export function isReplaceableD4(t: JobTask): boolean {
  return t.dimension === "D4" && t.homeTurfSlice === false;
}

export interface MergeReport {
  removed: string[];
  inserted: string[];
  /** Ids left untouched — everything that is not a replaceable D4 entry. */
  preserved: string[];
  insertAt: number;
}

/**
 * Splice `replacement` in place of the replaceable D4 entries of `set`.
 *
 * Refuses rather than producing a subtly wrong set when:
 *   - a replacement entry is not itself a replaceable D4 entry (wrong
 *     dimension, or a home-turf item smuggled into the aggregate);
 *   - a replacement id duplicates another replacement id, or collides with an
 *     id that is being PRESERVED (which would make ids non-unique);
 *   - there is nothing to replace (the merge has already run, or the set does
 *     not hold the failing items) — re-running would otherwise append a second
 *     copy of the new set.
 */
export function mergeD4(
  set: QuestionSet,
  replacement: readonly JobTask[],
): { set: QuestionSet; report: MergeReport } {
  const bad = replacement.filter((t) => !isReplaceableD4(t));
  if (bad.length) {
    throw new Error(
      `merge-d4: replacement holds ${bad.length} entr${bad.length === 1 ? "y" : "ies"} that are not non-home-turf D4: ` +
        bad.map((t) => `${t.id} (${t.dimension}, homeTurfSlice=${t.homeTurfSlice})`).join(", "),
    );
  }

  const removed = set.jobTasks.filter(isReplaceableD4).map((t) => t.id);
  if (removed.length === 0) {
    throw new Error(
      "merge-d4: the set holds no non-home-turf D4 entries to replace — refusing to append. " +
        "If the merge already ran, the swap is done; re-running it would duplicate the item set.",
    );
  }

  const preserved = set.jobTasks.filter((t) => !isReplaceableD4(t));
  const preservedIds = new Set(preserved.map((t) => t.id));
  const seen = new Set<string>();
  for (const t of replacement) {
    if (seen.has(t.id)) throw new Error(`merge-d4: duplicate replacement id ${t.id}`);
    seen.add(t.id);
    if (preservedIds.has(t.id)) {
      throw new Error(
        `merge-d4: replacement id ${t.id} collides with a preserved (non-D4 or home-turf) item id`,
      );
    }
  }

  const insertAt = set.jobTasks.findIndex(isReplaceableD4);
  const head = set.jobTasks.slice(0, insertAt).filter((t) => !isReplaceableD4(t));
  const tail = set.jobTasks.slice(insertAt).filter((t) => !isReplaceableD4(t));
  const jobTasks = [...head, ...replacement, ...tail];

  // Same object identities for every preserved entry — the merge rebuilds the
  // array, never the entries, which is what makes them serialise byte-identically.
  return {
    set: { ...set, jobTasks },
    report: { removed, inserted: replacement.map((t) => t.id), preserved: preserved.map((t) => t.id), insertAt },
  };
}

/** `seed.json` is written with one-space indent and NO trailing newline; the
 *  merge must reproduce that exactly or every untouched line shows up in the
 *  diff as whitespace churn. */
export function serialize(set: QuestionSet): string {
  return JSON.stringify(set, null, 1);
}

export async function main(
  seedPath = DEFAULT_SEED,
  replacementPath = DEFAULT_REPLACEMENT,
): Promise<MergeReport> {
  const set = JSON.parse(await readFile(seedPath, "utf8")) as QuestionSet;
  const replacement = JSON.parse(await readFile(replacementPath, "utf8")) as JobTask[];
  const { set: merged, report } = mergeD4(set, replacement);
  await writeFile(seedPath, serialize(merged), "utf8");
  return report;
}

if (import.meta.main) {
  const [seedPath, replacementPath] = process.argv.slice(2);
  const report = await main(seedPath ?? DEFAULT_SEED, replacementPath ?? DEFAULT_REPLACEMENT);
  console.log(
    `merge-d4: removed ${report.removed.length}, inserted ${report.inserted.length}, ` +
      `preserved ${report.preserved.length} (spliced at index ${report.insertAt})`,
  );
}
