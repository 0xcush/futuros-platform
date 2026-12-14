/** Run arms A/B on the expanded decision-maker bank with an OpenRouter spend cap. */
import { readFile } from "node:fs/promises";
import { runArm } from "./arms/ab.js";
import { assertSpendAllowed, defaultData, flagValue, resolveLiveApiKey, writeArtifact } from "./live.js";
import { projectCost, type UsageSample } from "./pilot.js";
import { renderQuestion } from "./questions/render-p2.js";
import { MATCHED_ANSWER_TOKENS } from "./score/packet-fit.js";
import type { JobTask, QuestionSet } from "./types.js";

const DEFAULT_QUESTIONS = "evals/h2h/questions/expand-decision-makers.json";
const DEFAULT_OUT = "evals/h2h/.cache/scored-expand.json";
const DEFAULT_MAX_USD = 50;

/** Rough per-call cost for matched arm B from phase-0 samples. */
const MATCHED_B_USD = 0.28;
const MATCHED_A_USD = 0.06;

export function estimateSpend(nA: number, nB: number): number {
  return nA * MATCHED_A_USD + nB * MATCHED_B_USD;
}

export function selectExpandItems(set: QuestionSet): JobTask[] {
  return set.jobTasks.filter((t) => (t.dimension === "D3" || t.dimension === "D4") && !t.homeTurfSlice);
}

async function main(): Promise<void> {
  assertSpendAllowed("expand-generate");
  const maxUsd = Number(flagValue(process.argv, "--max-usd") ?? DEFAULT_MAX_USD);
  const questionsPath = flagValue(process.argv, "--questions") ?? DEFAULT_QUESTIONS;
  const out = flagValue(process.argv, "--out") ?? DEFAULT_OUT;
  const set = JSON.parse(await readFile(questionsPath, "utf8")) as QuestionSet;
  const items = selectExpandItems(set);
  const arms = (flagValue(process.argv, "--arms") ?? "A,B").split(",") as Array<"A" | "B">;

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
  let spentUsd = 0;
  const samples: UsageSample[] = [];

  for (const item of items) {
    const question = renderQuestion(item, { template: "T1", framing: "matched" });
    for (const arm of arms) {
      if (done.has(`${item.id}:${arm}`)) continue;
      const est = arm === "B" ? MATCHED_B_USD : MATCHED_A_USD;
      if (spentUsd + est > maxUsd) {
        console.error(`budget cap $${maxUsd} reached at $${spentUsd.toFixed(2)} — stopping`);
        await writeArtifact(out, { kind: "scored-expand", n: items.length, rows, spentUsd, capped: true });
        console.log(JSON.stringify({ artifact: out, rows: rows.length, spentUsd, capped: true }, null, 2));
        return;
      }
      console.error(`expand ${rows.length + 1} ${item.id} ${arm}`);
      const r = await runArm({
        arm,
        framing: "matched",
        question,
        lang: item.lang,
        apiKey: resolveLiveApiKey(),
        data: defaultData(),
        maxTokens: MATCHED_ANSWER_TOKENS,
      });
      spentUsd += est;
      samples.push({ inputTokens: 80_000, cacheReadTokens: 10_000, outputTokens: arm === "B" ? 400 : 120 });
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
      await writeArtifact(out, { kind: "scored-expand", n: items.length, rows, spentUsd, partial: true });
    }
  }
  const projection = samples.length ? projectCost(samples, { anchorAB: 0, matchedAB: samples.length, nativeAB: 0 }) : null;
  await writeArtifact(out, {
    kind: "scored-expand",
    n: items.length,
    rows,
    spentUsd,
    projectedPerQuestionUsd: projection?.perQuestionUsd ?? null,
  });
  console.log(JSON.stringify({ artifact: out, rows: rows.length, spentUsd, capped: false }, null, 2));
}

if (import.meta.main) await main();
