#!/usr/bin/env bun
// Open-weight model selection runner.
//
// Usage:
//   OWM_ALLOW_SPEND=1 bun evals/owm/run.ts --pilot --route openrouter
//   OWM_ALLOW_SPEND=1 bun evals/owm/run.ts --model llama-3.3-70b --route sovereign
//   bun evals/owm/run.ts --score-only   # recompute composite from cache

import { mkdir, open, readFile, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { FsDataSource } from "../../server/chat/data-fs.js";
import { runModelArm } from "./arms/run.js";
import { d3d4Battery, evSlice, pilotItems } from "./battery.js";
import { loadQuestionSet } from "../h2h/questions/load.js";
import { OWM_MODELS } from "./models/manifest.js";
import { rankModels } from "./score/composite.js";
import { scoreRun } from "./score/item.js";
import type { ItemScoreRow, ModelRunResult, OwmRoute } from "./types.js";

const ROOT = import.meta.dir;
const CACHE = join(ROOT, ".cache");
const SEED = join(ROOT, "../h2h/questions/seed.json");
const CITES = join(ROOT, "../../public/data/citations.json");

function env(name: string): string | undefined {
  const v = process.env[name]?.trim();
  return v || undefined;
}

function parseArgs(argv: string[]) {
  const out: {
    pilot: boolean;
    scoreOnly: boolean;
    model?: string;
    route: OwmRoute;
  } = { pilot: false, scoreOnly: false, route: "openrouter" };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--pilot") out.pilot = true;
    else if (a === "--score-only") out.scoreOnly = true;
    else if (a === "--model") out.model = argv[++i];
    else if (a === "--route") out.route = argv[++i] as OwmRoute;
  }
  return out;
}

async function loadCacheRuns(): Promise<ModelRunResult[]> {
  const path = join(CACHE, "runs.json");
  try {
    return JSON.parse(await readFile(path, "utf8")) as ModelRunResult[];
  } catch {
    return [];
  }
}

async function saveCacheRuns(runs: ModelRunResult[]): Promise<void> {
  await mkdir(CACHE, { recursive: true });
  await writeFile(join(CACHE, "runs.json"), JSON.stringify(runs, null, 2));
}

const LOCK = join(CACHE, "runs.lock");
const LOCK_TIMEOUT_MS = 300_000;

/** Serialize cache read-modify-write so parallel `--model` workers don't clobber. */
async function withRunsLock<T>(fn: () => Promise<T>): Promise<T> {
  const deadline = Date.now() + LOCK_TIMEOUT_MS;
  while (Date.now() < deadline) {
    try {
      const fh = await open(LOCK, "wx");
      await fh.close();
      break;
    } catch {
      await new Promise((r) => setTimeout(r, 200));
    }
  }
  if (Date.now() >= deadline) throw new Error("timed out waiting for runs.json lock");
  try {
    return await fn();
  } finally {
    try {
      await unlink(LOCK);
    } catch {
      /* lock already gone */
    }
  }
}

async function appendCacheRun(run: ModelRunResult): Promise<void> {
  await withRunsLock(async () => {
    const runs = await loadCacheRuns();
    runs.push(run);
    await saveCacheRuns(runs);
  });
}

function apiKey(route: OwmRoute): string {
  if (route === "sovereign") {
    const k = env("SOVEREIGN_INFERENCE_KEY");
    if (!k) throw new Error("SOVEREIGN_INFERENCE_KEY required for sovereign route");
    return k;
  }
  const k = env("OPENROUTER_API_KEY");
  if (!k) throw new Error("OPENROUTER_API_KEY required for openrouter route");
  return k;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const { set } = await loadQuestionSet(SEED, CITES);
  const battery = args.pilot ? pilotItems(set.jobTasks) : d3d4Battery(set.jobTasks);
  const models = args.model ? OWM_MODELS.filter((m) => m.id === args.model) : OWM_MODELS;
  if (!models.length) throw new Error(`no models matched: ${args.model}`);

  let runs = await loadCacheRuns();
  const done = new Set(runs.map((r) => `${r.modelId}:${r.arm}:${r.itemId}`));

  if (!args.scoreOnly) {
    if (env("OWM_ALLOW_SPEND") !== "1") {
      throw new Error("Set OWM_ALLOW_SPEND=1 to run live generations");
    }
    const data = new FsDataSource(join(ROOT, "../../public/data"));
    const key = apiKey(args.route);
    const sovereignUrl = env("SOVEREIGN_INFERENCE_URL");

    for (const model of models) {
      for (const task of battery) {
        for (const arm of ["bare", "corpus"] as const) {
          const k = `${model.id}:${arm}:${task.id}`;
          if (done.has(k)) continue;
          console.error(`[owm] ${model.id} ${arm} ${task.id}`);
          const run = await runModelArm({
            modelId: model.id,
            arm,
            itemId: task.id,
            dimension: task.dimension as "D3" | "D4",
            question: task.question,
            lang: task.lang,
            apiKey: key,
            route: args.route,
            sovereignBaseUrl: sovereignUrl,
            data,
          });
          runs.push(run);
          done.add(k);
          await appendCacheRun(run);
        }
      }
    }
  }

  const taskById = new Map(battery.map((t) => [t.id, t]));
  const rows: ItemScoreRow[] = [];
  for (const run of runs) {
    const task = taskById.get(run.itemId);
    if (!task) continue;
    rows.push(scoreRun(run, task));
  }

  const ranked = rankModels(
    rows.filter((r) => evSlice(battery).some((t) => t.id === r.itemId)),
    models,
  );

  await mkdir(CACHE, { recursive: true });
  const report = {
    generatedAt: new Date().toISOString(),
    nItems: battery.length,
    nEv: evSlice(battery).length,
    ranking: ranked,
  };
  await writeFile(join(CACHE, "report.json"), JSON.stringify(report, null, 2));

  console.log(JSON.stringify(report, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
