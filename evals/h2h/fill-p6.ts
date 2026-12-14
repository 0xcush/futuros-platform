/** Merge sweep artifacts and print (or write) §P.6.5 / §P.6.6. */
import { readFile, writeFile } from "node:fs/promises";
import {
  drawSweep,
  formatP65,
  formatP66,
  ingestBoxSweep,
  scoreSweep,
  SWEEP_TEMPLATES,
  type SweepRowResult,
} from "./robustness-sweep.js";
import type { Arm, QuestionSet } from "./types.js";

const A = "evals/h2h/.cache/robustness-sweep-a.json";
const B = "evals/h2h/.cache/robustness-sweep-b.json";
const BOX = "evals/h2h/.cache/box-sweep";
const PREREG = "evals/h2h/prereg/PREREGISTRATION.md";

async function loadRows(path: string): Promise<SweepRowResult[]> {
  try {
    const d = JSON.parse(await readFile(path, "utf8")) as { rows?: SweepRowResult[] };
    return d.rows ?? [];
  } catch {
    return [];
  }
}

async function loadBox(template: (typeof SWEEP_TEMPLATES)[number]): Promise<{ id: string; arm: Arm; text: string }[]> {
  try {
    const raw = JSON.parse(await readFile(`${BOX}/results-cd-${template}.json`, "utf8")) as {
      id: string;
      arm: Arm;
      text?: string;
    }[];
    return raw.map((r) => ({ id: r.id, arm: r.arm, text: r.text ?? "" }));
  } catch {
    return [];
  }
}

export async function mergeSweepRows(): Promise<{ rows: SweepRowResult[]; items: ReturnType<typeof drawSweep> }> {
  const set = JSON.parse(await readFile("evals/h2h/questions/seed.json", "utf8")) as QuestionSet;
  const draw = drawSweep(set);
  let rows = [...(await loadRows(A)), ...(await loadRows(B))];
  for (const template of SWEEP_TEMPLATES) {
    const box = await loadBox(template);
    if (box.length) rows = ingestBoxSweep(rows, box, template);
  }
  return { rows, items: draw };
}

async function main(): Promise<void> {
  const write = process.argv.includes("--write");
  const { rows, items } = await mergeSweepRows();
  const scored = scoreSweep(rows, [...items.anchors, ...items.jobTasks]);
  const p65 = formatP65(scored);
  const p66 = formatP66(scored);
  const generated = rows.filter((r) => r.status === "generated").length;
  console.log(JSON.stringify({ generated, arms: [...new Set(rows.map((r) => r.arm))] }, null, 2));
  console.log(p65);
  console.log(p66);
  if (!write) return;
  let prereg = await readFile(PREREG, "utf8");
  const t65 =
    /#### P\.6\.5 Published pilot scores — \*\*\[FILLED AT PILOT COMPLETION, BEFORE THE LOCK\]\*\*\n\n\| Item type \|[\s\S]*?(?=\n#### P\.6\.6)/;
  const t66 =
    /#### P\.6\.6 Selected template per arm — \*\*\[FILLED AT PILOT COMPLETION, BEFORE THE LOCK\]\*\*\n\n\| Arm \|[\s\S]*?(?=\n---\n)/;
  if (!t65.test(prereg) || !t66.test(prereg)) throw new Error("P.6.5/P.6.6 blocks not found");
  prereg = prereg.replace(
    t65,
    `#### P.6.5 Published pilot scores\n\n${p65}\n\n`,
  );
  prereg = prereg.replace(
    t66,
    `#### P.6.6 Selected template per arm\n\n${p66}\n\n`,
  );
  await writeFile(PREREG, prereg);
  console.log("wrote", PREREG);
}

if (import.meta.main) await main();
