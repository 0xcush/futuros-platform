/** T1-matched questions.json for the scored C/D box run.
 *  Optional `--from <ab.json>` keeps only ids we generated on A/B and
 *  harvests arm-B evidence so D does not silently become C. */
import { mkdir, writeFile } from "node:fs/promises";
import { readFile } from "node:fs/promises";
import { harvestEvidence, type AbGenerationRow } from "../analyze.js";
import { figureFirstPacket } from "../arms/packet.js";
import { flagValue } from "../live.js";
import { selectSlice, type SliceId } from "../scored-generate.js";
import { toBoxQuestions } from "../questions/to-box.js";
import type { QuestionSet } from "../types.js";

const DEFAULT_OUT = "evals/h2h/.cache/box-scored";

async function main(): Promise<void> {
  const set = JSON.parse(await readFile("evals/h2h/questions/seed.json", "utf8")) as QuestionSet;
  const from = flagValue(process.argv, "--from");
  let keep: Set<string> | null = null;
  let harvested: Record<string, string> = {};
  if (from) {
    const ab = JSON.parse(await readFile(from, "utf8")) as { rows?: AbGenerationRow[] };
    keep = new Set((ab.rows ?? []).map((r) => r.id));
    harvested = harvestEvidence(ab.rows ?? []);
  }
  const slice = (flagValue(process.argv, "--slice") ?? "all") as SliceId;
  const OUT = flagValue(process.argv, "--out") ?? DEFAULT_OUT;
  await mkdir(OUT, { recursive: true });
  const sliceIds = new Set(selectSlice(set, slice === "all" ? "all" : slice).map((i) => i.id));
  let questions = toBoxQuestions(set, { framings: ["matched"], template: "T1" });
  questions = questions.filter((q) => sliceIds.has(q.id));
  if (keep) questions = questions.filter((q) => keep.has(q.id));
  const evidence: Record<string, string> = {};
  for (const q of questions) evidence[q.id] = figureFirstPacket(harvested[q.id] ?? "");
  await writeFile(`${OUT}/questions.json`, `${JSON.stringify(questions, null, 2)}\n`);
  await writeFile(`${OUT}/evidence.json`, `${JSON.stringify(evidence, null, 2)}\n`);
  const filled = Object.values(evidence).filter((v) => v.trim()).length;
  console.log(JSON.stringify({ out: OUT, n: questions.length, evidenceFilled: filled }, null, 2));
}

if (import.meta.main) await main();
