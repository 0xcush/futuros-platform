/** Write the 30-item × 3-template box payload for the §P.6 C/D sweep. */
import { mkdir, writeFile } from "node:fs/promises";
import { readFile } from "node:fs/promises";
import { drawSweep, SWEEP_TEMPLATES } from "../robustness-sweep.js";
import { toBoxQuestions } from "../questions/to-box.js";
import type { QuestionSet } from "../types.js";

const OUT = "evals/h2h/.cache/box-sweep";

async function main(): Promise<void> {
  const set = JSON.parse(await readFile("evals/h2h/questions/seed.json", "utf8")) as QuestionSet;
  const draw = drawSweep(set);
  const subset: QuestionSet = {
    version: set.version,
    seed: set.seed,
    anchors: draw.anchors,
    jobTasks: draw.jobTasks,
  };
  await mkdir(OUT, { recursive: true });
  const empty: Record<string, string> = {};
  for (const item of [...draw.anchors, ...draw.jobTasks]) empty[item.id] = "";
  await writeFile(`${OUT}/evidence.json`, `${JSON.stringify(empty, null, 2)}\n`);
  for (const template of SWEEP_TEMPLATES) {
    const questions = toBoxQuestions(subset, { framings: ["matched"], template });
    await writeFile(`${OUT}/questions-${template}.json`, `${JSON.stringify(questions, null, 2)}\n`);
  }
  console.log(JSON.stringify({ out: OUT, items: draw.anchors.length + draw.jobTasks.length, evidenceEmpty: Object.keys(empty).length }, null, 2));
}

if (import.meta.main) await main();
