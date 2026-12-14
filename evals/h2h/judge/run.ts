/** Blinded GPT + Gemini judging. Claude never judges.
 *  `--export` writes pasteable bundles. `--live` calls OpenRouter. */
import { mkdir, readFile, readdir, unlink, writeFile } from "node:fs/promises";
import { ANCHOR_SEED } from "../questions/rng.js";
import { assertSpendAllowed, flagValue, resolveLiveApiKey, writeArtifact } from "../live.js";
import type { QuestionSet } from "../types.js";
import {
  asRowArray,
  dedupeAbRows,
  dropForbiddenD1Arms,
  EXTRA_AB_PATHS,
  EXTRA_BOX_PATHS,
  mergeExpandSet,
  judgeSliceFor,
  judgedCellKeys,
  skipJudgedRows,
  type AbGenerationRow,
  type JudgeMapEntryLite,
} from "../analyze.js";
import { assertJudgeModelAllowed, judgeModel, type JudgeFamily } from "./cursor-models.js";
import {
  exportJudgeBundles,
  ingestVerdicts,
  type IngestedVerdict,
  type JudgeExportRow,
  type JudgeMapEntry,
} from "./export.js";

export function rowsToJudgeExport(rows: AbGenerationRow[], set: QuestionSet): JudgeExportRow[] {
  const tasks = new Map(set.jobTasks.map((t) => [t.id, t]));
  const out: JudgeExportRow[] = [];
  for (const row of rows) {
    const task = tasks.get(row.id);
    if (!task || !row.text?.trim()) continue;
    out.push({
      id: row.id,
      arm: row.arm,
      framing: row.framing,
      question: task.question,
      answer: row.text,
      rubric: task.rubric,
    });
  }
  return out;
}

export function bundleBlindIds(bundle: string): string[] {
  return [...bundle.matchAll(/\[(item-\d+)\]/g)].map((m) => m[1]!);
}

export function goldBands(
  map: Record<string, JudgeMapEntry>,
): Record<string, Array<{ axis: string; lo: number; hi: number }>> {
  const out: Record<string, Array<{ axis: string; lo: number; hi: number }>> = {};
  for (const [id, meta] of Object.entries(map)) {
    if (meta.kind !== "gold") continue;
    out[id] = Object.entries(meta.expectedBands).map(([axis, band]) => ({
      axis,
      lo: band.lo,
      hi: band.hi,
    }));
  }
  return out;
}

export async function callOpenRouterJudge(opts: {
  model: string;
  prompt: string;
  apiKey: string;
}): Promise<string> {
  assertJudgeModelAllowed(opts.model);
  const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${opts.apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: opts.model,
      temperature: 0,
      messages: [{ role: "user", content: opts.prompt }],
    }),
  });
  if (!res.ok) throw new Error(`judge ${opts.model} HTTP ${res.status}: ${await res.text()}`);
  const json = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
  const text = json.choices?.[0]?.message?.content ?? "";
  if (!text.trim()) throw new Error(`judge ${opts.model} returned empty content`);
  return text;
}

async function loadRowFile(path: string): Promise<AbGenerationRow[]> {
  try {
    const raw = JSON.parse(await readFile(path, "utf8")) as unknown;
    return asRowArray<AbGenerationRow>(raw).map((r) => ({
      id: r.id,
      arm: r.arm,
      framing: r.framing ?? "matched",
      text: r.text ?? "",
    }));
  } catch {
    return [];
  }
}

export async function loadJudgeInputs(argv: readonly string[], set: QuestionSet): Promise<AbGenerationRow[]> {
  const inPath = flagValue(argv, "--in") ?? "evals/h2h/.cache/scored-ab.json";
  const boxPath = flagValue(argv, "--box") ?? "evals/h2h/.cache/box-scored/results-cd.json";
  const onlyIn = argv.includes("--only-in");
  const rows: AbGenerationRow[] = [];
  if (onlyIn) {
    rows.push(...(await loadRowFile(inPath)));
  } else {
    for (const path of [inPath, "evals/h2h/.cache/phase0.json", ...EXTRA_AB_PATHS, boxPath, ...EXTRA_BOX_PATHS]) {
      rows.push(...(await loadRowFile(path)));
    }
  }
  let next = dropForbiddenD1Arms(dedupeAbRows(rows), set);
  const skipPath = flagValue(argv, "--skip-map");
  if (skipPath) {
    try {
      const map = JSON.parse(await readFile(skipPath, "utf8")) as Record<string, JudgeMapEntryLite>;
      next = skipJudgedRows(next, judgedCellKeys(map));
    } catch {
      /* skip-map optional */
    }
  }
  if (!argv.includes("--all-tasks")) {
    next = next.filter((row) => {
      const slice = judgeSliceFor(row.id, set);
      return slice === "HT" || slice === "D3" || slice === "D4";
    });
  }
  return next;
}

async function judgeOneBundle(opts: {
  model: string;
  prompt: string;
  apiKey: string;
  expectedIds: string[];
  golds: ReturnType<typeof goldBands>;
  attempts?: number;
}): Promise<{ raw: string; parsed: ReturnType<typeof ingestVerdicts> }> {
  let lastErr: Error | undefined;
  const attempts = opts.attempts ?? 3;
  for (let i = 1; i <= attempts; i++) {
    try {
      const raw = await callOpenRouterJudge({ model: opts.model, prompt: opts.prompt, apiKey: opts.apiKey });
      const parsed = ingestVerdicts(raw, opts.expectedIds, opts.golds);
      if (!parsed.goldsPassed && i < attempts) {
        lastErr = new Error("golds failed — re-running bundle");
        continue;
      }
      return { raw, parsed };
    } catch (err) {
      lastErr = err instanceof Error ? err : new Error(String(err));
    }
  }
  throw lastErr ?? new Error("judge bundle failed");
}

async function main(): Promise<void> {
  const live = process.argv.includes("--live");
  if (live) assertSpendAllowed("judge-run");
  const viaCursor = process.argv.includes("--via-cursor");
  const seed = JSON.parse(await readFile("evals/h2h/questions/seed.json", "utf8")) as QuestionSet;
  const set = await mergeExpandSet(seed);
  const rows = await loadJudgeInputs(process.argv, set);
  const exportRows = rowsToJudgeExport(rows, set);
  const perBundle = Number(flagValue(process.argv, "--items-per-bundle") ?? "40");
  const { bundles, map } = exportJudgeBundles(exportRows, ANCHOR_SEED, Number.isFinite(perBundle) ? perBundle : 40);
  const exportDir = flagValue(process.argv, "--out") ?? "evals/h2h/.cache/judge";
  await mkdir(exportDir, { recursive: true });
  await writeArtifact(`${exportDir}/judge-map.json`, map);
  for (const name of await readdir(exportDir)) {
    if (/^bundle-\d+\.txt$/.test(name)) await unlink(`${exportDir}/${name}`);
  }
  for (const [i, bundle] of bundles.entries()) {
    const name = `${exportDir}/bundle-${String(i + 1).padStart(2, "0")}.txt`;
    await writeFile(name, bundle.endsWith("\n") ? bundle : `${bundle}\n`);
  }
  console.log(JSON.stringify({ bundles: bundles.length, items: exportRows.length, live, viaCursor }, null, 2));
  if (!live) return;

  const families: JudgeFamily[] = ["gpt", "gemini"];
  const golds = goldBands(map);
  const ingested: Record<string, { model: string; goldsPassed: boolean; n: number; verdicts: IngestedVerdict[] }> = {};
  for (const family of families) {
    const model = judgeModel(family, viaCursor ? "cursor" : "openrouter");
    const verdicts: IngestedVerdict[] = [];
    let goldsPassed = true;
    for (const [i, bundle] of bundles.entries()) {
      const replyPath = `${exportDir}/reply-${family}-${String(i + 1).padStart(2, "0")}.txt`;
      const expectedIds = bundleBlindIds(bundle);
      try {
        const existing = await readFile(replyPath, "utf8");
        const parsed = ingestVerdicts(existing, expectedIds, golds);
        console.error(`judge ${family} bundle ${i + 1}/${bundles.length} resume`);
        goldsPassed = goldsPassed && parsed.goldsPassed;
        verdicts.push(...parsed.verdicts);
        continue;
      } catch {
        /* missing or unparseable — call the model */
      }
      console.error(`judge ${family} bundle ${i + 1}/${bundles.length} ${model}`);
      const { raw, parsed } = await judgeOneBundle({
        model,
        prompt: bundle,
        apiKey: resolveLiveApiKey(),
        expectedIds,
        golds,
      });
      await writeFile(replyPath, raw);
      goldsPassed = goldsPassed && parsed.goldsPassed;
      verdicts.push(...parsed.verdicts);
    }
    ingested[family] = { model, goldsPassed, n: verdicts.length, verdicts };
    await writeArtifact(`${exportDir}/verdicts-${family}.json`, ingested[family]);
  }
  console.log(JSON.stringify({ judged: Object.keys(ingested), bundles: bundles.length }, null, 2));
}

if (import.meta.main) await main();
