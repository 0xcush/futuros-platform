/** V2 gate: arm-B evidence must fit the D-primary window before C/D box spend.
 *
 *  Mirrors `write-scored-payload.ts`: harvest arm-B evidence, apply
 *  `figureFirstPacket`, then score with the same 4,096-token budget as arm D.
 *  Exits non-zero when the fit rate is below the threshold (default 85%). */
import { readFile } from "node:fs/promises";
import { harvestEvidence, type AbGenerationRow } from "./analyze.js";
import { figureFirstPacket } from "./arms/packet.js";
import { flagValue } from "./live.js";
import { renderQuestion } from "./questions/render-p2.js";
import { packetFit, type PacketFitItem } from "./score/packet-fit.js";
import type { JobTask, QuestionSet } from "./types.js";

export const DEFAULT_FIT_THRESHOLD = 0.85;

export interface PreflightInput {
  set: QuestionSet;
  evidenceById: Readonly<Record<string, string>>;
  /** When set, only these job-task ids are scored (confirmatory stratum filter). */
  ids?: ReadonlySet<string>;
  applyFigureFirst?: boolean;
  figureFirstMaxChars?: number;
}

export interface PreflightResult {
  threshold: number;
  fit: ReturnType<typeof packetFit>;
  missingEvidence: string[];
  consideredIds: string[];
}

export function buildPacketFitItems(args: PreflightInput): PacketFitItem[] {
  const applyFigureFirst = args.applyFigureFirst ?? true;
  const maxChars = args.figureFirstMaxChars ?? 8_000;
  const items: PacketFitItem[] = [];
  for (const task of args.set.jobTasks) {
    if (task.dimension !== "D3" && task.dimension !== "D4") continue;
    if (args.ids && !args.ids.has(task.id)) continue;
    const raw = args.evidenceById[task.id] ?? "";
    const evidence = applyFigureFirst ? figureFirstPacket(raw, maxChars) : raw;
    items.push({
      id: task.id,
      dimension: task.dimension,
      evidence,
      renderedQuestion: renderQuestion(task, { template: "T1", framing: "matched" }),
    });
  }
  return items;
}

export function runPacketPreflight(
  args: PreflightInput,
  threshold = DEFAULT_FIT_THRESHOLD,
): PreflightResult {
  const consideredIds = args.set.jobTasks
    .filter((t) => (t.dimension === "D3" || t.dimension === "D4") && (!args.ids || args.ids.has(t.id)))
    .map((t) => t.id);
  const missingEvidence = consideredIds.filter((id) => !(args.evidenceById[id] ?? "").trim());
  const fit = packetFit(buildPacketFitItems(args));
  return { threshold, fit, missingEvidence, consideredIds };
}

export function preflightPasses(result: PreflightResult): boolean {
  if (result.fit.considered === 0) return false;
  if (result.fit.rate === null) return false;
  // An empty packet on a scored id is arm D degenerating to arm C.
  if (result.missingEvidence.length > 0) return false;
  return result.fit.rate >= result.threshold;
}

async function loadEvidence(from: string): Promise<Record<string, string>> {
  const raw = JSON.parse(await readFile(from, "utf8")) as
    | { rows?: AbGenerationRow[] }
    | Record<string, string>;
  if ("rows" in raw && Array.isArray(raw.rows)) return harvestEvidence(raw.rows);
  return raw as Record<string, string>;
}

async function main(): Promise<void> {
  const questionsPath = flagValue(process.argv, "--questions") ?? "evals/h2h/questions/seed.json";
  const from = flagValue(process.argv, "--from");
  if (!from) {
    console.error("usage: bun evals/h2h/packet-preflight.ts --from <scored-ab.json|evidence.json> [--questions path] [--threshold 0.85] [--ids id1,id2]");
    process.exit(2);
  }
  const thresholdRaw = flagValue(process.argv, "--threshold");
  const threshold = thresholdRaw ? Number(thresholdRaw) : DEFAULT_FIT_THRESHOLD;
  const set = JSON.parse(await readFile(questionsPath, "utf8")) as QuestionSet;
  const evidenceById = await loadEvidence(from);
  const idsRaw = flagValue(process.argv, "--ids");
  const ids = idsRaw ? new Set(idsRaw.split(",").map((s) => s.trim()).filter(Boolean)) : undefined;
  const result = runPacketPreflight({ set, evidenceById, ids }, threshold);
  const pass = preflightPasses(result);
  console.log(
    JSON.stringify(
      {
        pass,
        threshold,
        considered: result.fit.considered,
        fitted: result.fit.fitted,
        rate: result.fit.rate,
        truncated: result.fit.truncated,
        empty: result.fit.empty,
        missingEvidence: result.missingEvidence.length,
        nonFitting: result.fit.rows.filter((r) => !r.fits).map((r) => r.id),
      },
      null,
      2,
    ),
  );
  if (!pass) process.exit(1);
}

if (import.meta.main) await main();
