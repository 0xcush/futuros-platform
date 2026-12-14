/** Scored A/B generation. Refuses unless the prereg is locked.
 *  --phase0: 10 job-tasks, arm B only (cost pilot).
 *  --ab --limit N: first N job-tasks + first N anchors, arms A and B. */
import { readFile } from "node:fs/promises";
import { runArm } from "./arms/ab.js";
import { assertSpendAllowed, defaultData, flagValue, resolveLiveApiKey, writeArtifact } from "./live.js";
import { assertGatesBeforeGeneration } from "./orchestrate.js";
import { lockPreregVerified, type PreregLock } from "./prereg/lock.js";
import { loadQuestionSet } from "./questions/load.js";
import { renderQuestion } from "./questions/render-p2.js";
import { MATCHED_ANSWER_TOKENS } from "./score/packet-fit.js";
import type { AnchorItem, JobTask, QuestionSet } from "./types.js";

export function prioritizeItems(set: QuestionSet): Array<AnchorItem | JobTask> {
  const ev = set.jobTasks.filter((t) => t.expectedValues.length === 1);
  const evIds = new Set(ev.map((t) => t.id));
  const d6 = set.jobTasks.filter((t) => t.dimension === "D6" && !evIds.has(t.id));
  const d6Ids = new Set(d6.map((t) => t.id));
  const ht = set.jobTasks.filter((t) => t.homeTurfSlice && !evIds.has(t.id) && !d6Ids.has(t.id));
  const htIds = new Set(ht.map((t) => t.id));
  const rest = set.jobTasks.filter((t) => !evIds.has(t.id) && !d6Ids.has(t.id) && !htIds.has(t.id));
  return [...ev, ...d6, ...ht, ...rest, ...set.anchors.filter((a) => a.dimension === "D1"), ...set.anchors.filter((a) => a.dimension === "D2")];
}

export type SliceId = "all" | "d1" | "d2-ht" | "d3" | "d4";

/** Locked slices for the four-dimension fill. Home-turf is D2 primary (MF5). */
export function selectSlice(set: QuestionSet, slice: SliceId): Array<AnchorItem | JobTask> {
  if (slice === "d1") return set.anchors.filter((a) => a.dimension === "D1");
  if (slice === "d2-ht") return set.jobTasks.filter((t) => t.homeTurfSlice);
  if (slice === "d3") return set.jobTasks.filter((t) => t.dimension === "D3" && !t.homeTurfSlice);
  if (slice === "d4") return set.jobTasks.filter((t) => t.dimension === "D4" && !t.homeTurfSlice);
  return prioritizeItems(set);
}

const LOCK = "evals/h2h/prereg/lock.json";

async function loadLock(): Promise<PreregLock> {
  const raw = JSON.parse(await readFile(LOCK, "utf8")) as PreregLock;
  const { sha256 } = await loadQuestionSet("evals/h2h/questions/seed.json", "public/data/citations.json");
  await lockPreregVerified("evals/h2h/prereg/PREREGISTRATION.md", sha256, raw.scorerGitSha);
  assertGatesBeforeGeneration(raw);
  return raw;
}

async function main(): Promise<void> {
  assertSpendAllowed("scored-generate");
  const lock = await loadLock();
  const set = JSON.parse(await readFile("evals/h2h/questions/seed.json", "utf8")) as QuestionSet;
  const phase0 = process.argv.includes("--phase0");
  const slice = (flagValue(process.argv, "--slice") ?? (phase0 ? "all" : "all")) as SliceId;
  if (!["all", "d1", "d2-ht", "d3", "d4"].includes(slice)) throw new Error(`unknown --slice ${slice}`);
  const armFlag = flagValue(process.argv, "--arms");
  const parsed = (phase0 ? ["B"] : armFlag ? armFlag.split(",") : slice === "d1" ? ["A"] : ["A", "B"]) as string[];
  if (parsed.some((a) => a !== "A" && a !== "B")) {
    throw new Error("scored-generate is A/B only — C and D run on the box");
  }
  const arms = parsed as Array<"A" | "B">;
  if (slice === "d1" && arms.includes("B")) {
    throw new Error("D1 is A-vs-C only — B and D do not run");
  }
  const selected = phase0 ? set.jobTasks : selectSlice(set, slice);
  const limitRaw = flagValue(process.argv, "--limit");
  const items = limitRaw ? selected.slice(0, Number(limitRaw)) : selected;
  const out = flagValue(process.argv, "--out") ?? (phase0 ? "evals/h2h/.cache/phase0.json" : "evals/h2h/.cache/scored-ab.json");
  const rows: Array<Record<string, unknown>> = [];
  if (process.argv.includes("--resume")) {
    try {
      const prev = JSON.parse(await readFile(out, "utf8")) as { rows?: Array<Record<string, unknown>> };
      rows.push(...(prev.rows ?? []));
    } catch {
      /* fresh */
    }
  }
  const done = new Set(rows.map((r) => `${r.id}:${r.arm}`));
  for (const item of items) {
    const question = renderQuestion(item, { template: "T1", framing: "matched" });
    for (const arm of arms) {
      if (done.has(`${item.id}:${arm}`)) continue;
      console.error(`scored ${rows.length + 1} ${item.id} ${arm}`);
      const r = await runArm({
        arm,
        framing: "matched",
        question,
        lang: item.lang,
        apiKey: resolveLiveApiKey(),
        data: defaultData(),
        maxTokens: MATCHED_ANSWER_TOKENS,
      });
      rows.push({
        id: item.id,
        arm,
        framing: "matched" as const,
        text: r.text,
        truncated: r.truncated,
        evidence: r.evidence,
        returnedIds: [...r.returnedIds],
        sourceValues: Object.fromEntries(r.sourceValues),
        hadDone: r.hadDone,
      });
      await writeArtifact(out, {
        kind: phase0 ? "phase0" : "scored-ab",
        lock: lock.preregSha256,
        n: items.length,
        rows,
        partial: true,
      });
    }
  }
  await writeArtifact(out, { kind: phase0 ? "phase0" : "scored-ab", lock: lock.preregSha256, n: items.length, rows });
  console.log(JSON.stringify({ artifact: out, n: items.length, rows: rows.length }, null, 2));
}

if (import.meta.main) await main();
