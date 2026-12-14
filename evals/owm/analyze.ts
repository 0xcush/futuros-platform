#!/usr/bin/env bun
/** Generate h2h-aligned OWM analysis from runs.json — writes analysis.json + REPORT.md. */
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { loadQuestionSet } from "../h2h/questions/load.js";
import { d3d4Battery, evSlice } from "./battery.js";
import { OWM_MODELS } from "./models/manifest.js";
import {
  corpusLiftTests,
  evItemIds,
  formatReportMarkdown,
  modelReadout,
  rankByCorpusEv,
  runLiftFamily,
  toOwmScoredRows,
} from "./report.js";
import { rankModels } from "./score/composite.js";
import { scoreRun } from "./score/item.js";
import type { ItemScoreRow } from "./types.js";

const ROOT = import.meta.dir;
const CACHE = join(ROOT, ".cache");

async function main() {
  const { set } = await loadQuestionSet(
    join(ROOT, "../h2h/questions/seed.json"),
    join(ROOT, "../../public/data/citations.json"),
  );
  const battery = d3d4Battery(set.jobTasks);
  const evTasks = evSlice(battery);
  const evIds = evItemIds(battery);
  const runs = JSON.parse(await readFile(join(CACHE, "runs.json"), "utf8"));
  const taskById = new Map(battery.map((t) => [t.id, t]));
  const rows: ItemScoreRow[] = [];
  for (const run of runs) {
    const task = taskById.get(run.itemId);
    if (task) rows.push(scoreRun(run, task));
  }

  const evRows = rows.filter((r) => evIds.has(r.itemId));
  const scored = toOwmScoredRows(rows, evIds);
  const totalTarget = OWM_MODELS.length * battery.length * 2;

  const models = OWM_MODELS.map((m) => modelReadout(rows, scored, m, runs, battery.length));
  const corpusRanking = rankByCorpusEv(scored, OWM_MODELS);
  const liftFamily = runLiftFamily(scored, OWM_MODELS.map((m) => m.id));
  const liftAll = corpusLiftTests(scored, OWM_MODELS.map((m) => m.id));
  const compositeRanking = rankModels(evRows, OWM_MODELS);

  // Tier-1 (strict open-weight): exclude models with unverified self-host eligibility.
  const tier1Eligible = OWM_MODELS.filter((m) => !m.tier1Notes?.toLowerCase().includes("unverified"));
  const completeModels = models.filter((m) => m.coveragePct >= 99);
  const completeTier1 = completeModels.filter((m) =>
    tier1Eligible.some((t) => t.id === m.modelId),
  );
  const topCorpus = corpusRanking[0];
  const topComposite = compositeRanking[0];
  const tier1CorpusLeader =
    corpusRanking.find((r) => completeTier1.some((m) => m.modelId === r.modelId))
    ?? corpusRanking.find((r) => tier1Eligible.some((t) => t.id === r.modelId))
    ?? topCorpus;
  const leaderReadout = models.find((m) => m.modelId === tier1CorpusLeader.modelId)!;
  const kimi = models.find((m) => m.modelId === "kimi-k3");
  const runnerUp =
    corpusRanking.find(
      (r) =>
        r.modelId !== tier1CorpusLeader.modelId
        && completeTier1.some((m) => m.modelId === r.modelId),
    ) ?? null;
  const recommendation = {
    modelId: tier1CorpusLeader.modelId,
    displayName: tier1CorpusLeader.displayName,
    runnerUpId: runnerUp?.modelId ?? null,
    runnerUpName: runnerUp?.displayName ?? null,
    rationale:
      `**Recommended (tier-1 / strict open-weight): ${tier1CorpusLeader.displayName}.** ` +
      `Among fully covered self-hostable models it leads corpus EV accuracy ` +
      `(${(tier1CorpusLeader.corpusEvAccuracy * 100).toFixed(1)}%, n=${leaderReadout.nEvScoredCorpus}) ` +
      `with corpus lift ${(leaderReadout.liftPooled.lift * 100).toFixed(1)}% ` +
      `(McNemar p=${leaderReadout.liftPooled.testable ? leaderReadout.liftPooled.pValue.toExponential(2) : "n/a"}). ` +
      `Composite rank #${compositeRanking.find((c) => c.modelId === tier1CorpusLeader.modelId)?.rank} ` +
      `(composite leader overall: ${topComposite.displayName}). ` +
      (runnerUp
        ? `**Runner-up:** ${runnerUp.displayName} (corpus EV ${(runnerUp.corpusEvAccuracy * 100).toFixed(1)}%). `
        : "") +
      (kimi
        ? `Kimi K3 is the strongest raw corpus performer in this screening ` +
          `(${(topCorpus.corpusEvAccuracy * 100).toFixed(1)}% corpus EV at ${kimi.coveragePct.toFixed(0)}% coverage) ` +
          `but is **tier-1-unverified** (API/weights/license unclear): exclude under locked tier-1, ` +
          `reconsider only if public weights + commercial fine-tune license are confirmed. `
        : "") +
      `Execution was **OpenRouter-only** (amendment 2026-08-24); deployability uses static rubrics. ` +
      `Nemotron OR screening used the Super-120B proxy, not the 70B HF weights.`,
  };

  const analysis = {
    generatedAt: new Date().toISOString(),
    totalRuns: runs.length,
    totalTarget,
    coveragePct: (runs.length / totalTarget) * 100,
    nItems: battery.length,
    nEv: evTasks.length,
    corpusRanking,
    liftFamily,
    liftAll,
    models,
    compositeRanking,
    recommendation,
    errors: runs.filter((r: { error?: string }) => r.error).length,
    emptyText: runs.filter((r: { text?: string; error?: string }) => !r.error && !r.text?.trim()).length,
  };

  await mkdir(CACHE, { recursive: true });
  await writeFile(join(CACHE, "analysis.json"), JSON.stringify(analysis, null, 2));
  await writeFile(join(ROOT, "REPORT.md"), formatReportMarkdown(analysis));
  console.log(JSON.stringify(analysis, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
