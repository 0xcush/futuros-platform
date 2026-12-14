/** Score A/B + C/D artifacts and write the causal-decomposition report.
 *  Unscorable rows are dropped and counted, never zero-filled. */
import { readFile } from "node:fs/promises";
import { writeArtifact } from "./live.js";
import {
  accountBoxRun,
  buildQuestionIndex,
  d6Calibration,
  ingestBoxResults,
  runPrimaryFamily,
  separateD2,
  type BoxResultRow,
  type D6Calibration,
  type DroppedRow,
  type RowsByDimension,
} from "./orchestrate.js";
import { scoreAnchor, scoreItem } from "./score/accuracy.js";
import { packetFit } from "./score/packet-fit.js";
import { scoreProvenance, type ProvenanceScore } from "./score/provenance.js";
import { scoreReliability } from "./score/reliability.js";
import { renderQuestion } from "./questions/render-p2.js";
import { decompose, toScoredRows, type ItemOutcome, type ScoredRow } from "./report.js";
import type { Arm, Framing, QuestionSet } from "./types.js";

export interface AbGenerationRow {
  id: string;
  arm: Arm;
  framing: Framing;
  text: string;
  truncated?: boolean;
  hadDone?: boolean;
  evidence?: string;
  returnedIds?: string[];
  sourceValues?: Record<string, number[]>;
}

export interface AbIngest {
  outcomes: ItemOutcome[];
  dropped: DroppedRow[];
  provenance: Array<{ id: string; arm: Arm; score: ProvenanceScore }>;
}

export function ingestAbResults(rows: AbGenerationRow[], set: QuestionSet): AbIngest {
  const index = buildQuestionIndex(set);
  const outcomes: ItemOutcome[] = [];
  const dropped: DroppedRow[] = [];
  const provenance: AbIngest["provenance"] = [];

  for (const row of rows) {
    if (row.arm !== "A" && row.arm !== "B") continue;
    if (!row.text?.trim()) {
      dropped.push({
        id: row.id,
        arm: row.arm,
        framing: row.framing,
        failureClass: "empty_generation",
        reason: "no generation was produced — dropped, not zero-filled",
      });
      continue;
    }
    provenance.push({
      id: row.id,
      arm: row.arm,
      score: scoreProvenance(
        {
          text: row.text,
          returnedIds: new Set(row.returnedIds ?? []),
          sourceValues: new Map(Object.entries(row.sourceValues ?? {})),
        },
        row.arm,
      ),
    });

    const anchor = index.anchors.get(row.id);
    if (anchor) {
      outcomes.push({
        id: row.id,
        dimension: anchor.dimension,
        arm: row.arm,
        framing: row.framing,
        anchorCorrect: scoreAnchor(row.text, anchor),
      });
      continue;
    }
    const task = index.jobTasks.get(row.id);
    if (!task) continue;
    const expected = task.expectedValues[0];
    const numericCorrect = scoreItem(row.text, expected).correct;
    if (task.dimension === "D6") {
      const rel = scoreReliability(
        { text: row.text, truncated: Boolean(row.truncated), hadDone: row.hadDone !== false },
        { expectAbstention: task.expectAbstention, lang: task.lang },
        numericCorrect,
      );
      outcomes.push({
        id: row.id,
        dimension: task.dimension,
        arm: row.arm,
        framing: row.framing,
        homeTurfSlice: task.homeTurfSlice,
        d6Cell: rel.cell,
      });
      continue;
    }
    outcomes.push({
      id: row.id,
      dimension: task.dimension,
      arm: row.arm,
      framing: row.framing,
      homeTurfSlice: task.homeTurfSlice,
      numeric: { correct: numericCorrect },
    });
  }
  return { outcomes, dropped, provenance };
}

export function dedupeAbRows(rows: AbGenerationRow[]): AbGenerationRow[] {
  const byKey = new Map<string, AbGenerationRow>();
  for (const row of rows) byKey.set(`${row.id}:${row.arm}`, row);
  return [...byKey.values()];
}

export function dedupeBoxRows(rows: BoxResultRow[]): BoxResultRow[] {
  const byKey = new Map<string, BoxResultRow>();
  for (const row of rows) byKey.set(`${row.id}:${row.arm}`, row);
  return [...byKey.values()];
}

/** D1 is A-vs-C only. A leaked B/D row on a D1 id is a protocol error — drop it. */
export function dropForbiddenD1Arms<T extends { id: string; arm: Arm }>(
  rows: T[],
  set: QuestionSet,
): T[] {
  const d1 = new Set(set.anchors.filter((a) => a.dimension === "D1").map((a) => a.id));
  return rows.filter((row) => !(d1.has(row.id) && (row.arm === "B" || row.arm === "D")));
}

export const EXPAND_QUESTIONS_PATH = "evals/h2h/questions/expand-decision-makers.json";

export const EXTRA_AB_PATHS = [
  "evals/h2h/.cache/scored-d2ht.json",
  "evals/h2h/.cache/scored-d3.json",
  "evals/h2h/.cache/scored-d4.json",
  "evals/h2h/.cache/scored-expand.json",
];

/** Merge expand-battery tasks so ingest/judge slices resolve exp-* ids. */
export async function mergeExpandSet(set: QuestionSet): Promise<QuestionSet> {
  const expand = await loadJson<QuestionSet>(EXPAND_QUESTIONS_PATH, {
    version: "0",
    seed: 0,
    anchors: [],
    jobTasks: [],
  });
  if (!expand.jobTasks.length) return set;
  const seen = new Set(set.jobTasks.map((t) => t.id));
  const extra = expand.jobTasks.filter((t) => !seen.has(t.id));
  if (!extra.length) return set;
  return { ...set, jobTasks: [...set.jobTasks, ...extra] };
}
export const EXTRA_BOX_PATHS = [
  "evals/h2h/.cache/box-d1/results-cd.json",
  "evals/h2h/.cache/box-d2ht/results-cd.json",
  "evals/h2h/.cache/box-d2ht/results-d.json",
  "evals/h2h/.cache/box-d3/results-cd.json",
  "evals/h2h/.cache/box-d3/results-d.json",
  "evals/h2h/.cache/box-d4/results-cd.json",
  "evals/h2h/.cache/box-d4/results-d.json",
];
/** Existing EV judges + the D2/remainder fill. Blind ids are namespaced per dir. */
export const JUDGE_DIRS = [
  "evals/h2h/.cache/judge",
  "evals/h2h/.cache/judge-fill",
  "evals/h2h/.cache/judge-expand",
];

export type JudgeMapEntryLite = { kind: string; arm?: Arm; id?: string };
export type JudgeMeans = Partial<
  Record<Arm, { n: number; decision_usefulness: number; actionability: number; jurisdictional_specificity: number; epistemic_calibration: number }>
>;
export type JudgeSlice = "HT" | "D3" | "D4" | "other";

export function judgedCellKeys(map: Record<string, JudgeMapEntryLite>): Set<string> {
  const keys = new Set<string>();
  for (const meta of Object.values(map)) {
    if (meta.kind === "real" && meta.id && meta.arm) keys.add(`${meta.id}:${meta.arm}`);
  }
  return keys;
}

export function skipJudgedRows<T extends { id: string; arm: string }>(rows: T[], judged: Set<string>): T[] {
  return rows.filter((row) => !judged.has(`${row.id}:${row.arm}`));
}

export function namespaceJudgeDir(
  dirLabel: string,
  map: Record<string, JudgeMapEntryLite>,
  families: Record<string, { verdicts: Array<Record<string, unknown>> }>,
): { map: Record<string, JudgeMapEntryLite>; families: Record<string, { verdicts: Array<Record<string, unknown>> }> } {
  const prefix = `${dirLabel}:`;
  const outMap: Record<string, JudgeMapEntryLite> = {};
  for (const [id, meta] of Object.entries(map)) outMap[`${prefix}${id}`] = meta;
  const outFam: Record<string, { verdicts: Array<Record<string, unknown>> }> = {};
  for (const [family, pack] of Object.entries(families)) {
    outFam[family] = {
      verdicts: pack.verdicts.map((v) => ({
        ...v,
        blindId: `${prefix}${String(v.blindId ?? v.id ?? "")}`,
      })),
    };
  }
  return { map: outMap, families: outFam };
}

export function mergeJudgePacks(
  packs: Array<{ map: Record<string, JudgeMapEntryLite>; families: Record<string, { verdicts: Array<Record<string, unknown>> }> }>,
): { map: Record<string, JudgeMapEntryLite>; families: Record<string, { verdicts: Array<Record<string, unknown>> }> } {
  const map: Record<string, JudgeMapEntryLite> = {};
  const families: Record<string, { verdicts: Array<Record<string, unknown>> }> = {};
  for (const pack of packs) {
    Object.assign(map, pack.map);
    for (const [family, body] of Object.entries(pack.families)) {
      (families[family] ??= { verdicts: [] }).verdicts.push(...body.verdicts);
    }
  }
  return { map, families };
}

export function judgeSliceFor(questionId: string | undefined, set: QuestionSet): JudgeSlice {
  if (!questionId) return "other";
  const task = set.jobTasks.find((t) => t.id === questionId);
  if (!task) return "other";
  if (task.homeTurfSlice) return "HT";
  if (task.dimension === "D3" || task.dimension === "D4") return task.dimension;
  return "other";
}

export function asRowArray<T>(raw: unknown): T[] {
  if (Array.isArray(raw)) return raw as T[];
  if (raw && typeof raw === "object" && Array.isArray((raw as { rows?: unknown }).rows)) {
    return (raw as { rows: T[] }).rows;
  }
  return [];
}

export function harvestEvidence(rows: AbGenerationRow[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const row of rows) {
    if (row.arm !== "B") continue;
    if (typeof row.evidence === "string" && row.evidence.trim()) out[row.id] = row.evidence;
  }
  return out;
}

export function rowsByDimension(scored: ScoredRow[], set: QuestionSet): RowsByDimension {
  const d2 = separateD2(scored, set);
  const by: RowsByDimension = {};
  for (const row of scored) {
    if (row.dimension === "D2") continue;
    (by[row.dimension] ??= []).push(row);
  }
  by.D2 = d2.homeTurf;
  return by;
}

function pct(n: number): string {
  return Number.isFinite(n) ? `${Math.round(n * 1000) / 10}%` : "—";
}

export function formatReport(args: {
  lockSha: string;
  scored: ScoredRow[];
  family: ReturnType<typeof runPrimaryFamily>;
  decomp: ReturnType<typeof decompose>;
  accounting: ReturnType<typeof accountBoxRun>;
  droppedAb: number;
  provenanceB: { claims: number; traceable: number; valuesConfirmed: number; valuesChecked: number };
  judges?: Record<string, JudgeMeans>;
  judgesBySlice?: Partial<Record<JudgeSlice, Record<string, JudgeMeans>>>;
  d6?: D6Calibration;
}): string {
  const lines = [
    "# Futuros × Latam-GPT head-to-head — analysis",
    "",
    "Interpretation and next-step robustness: `evals/h2h/STUDY-BRIEF.md`.",
    "",
    `Prereg lock: \`${args.lockSha}\`. Unscorable rows dropped and counted, never zero-filled.`,
    "Judges: GPT-family + Gemini-family only. Claude never judges.",
    "",
    "## Run accounting",
    "",
    `| Metric | n |`,
    `|---|---|`,
    `| Scored rows | ${args.scored.length} |`,
    `| A/B empty/dropped | ${args.droppedAb} |`,
    `| Box harness failures | ${args.accounting.harnessFailures} |`,
    `| Box deployment failures | ${args.accounting.deploymentFailures} |`,
    `| Box ranking failures | ${args.accounting.rankingFailures} |`,
    `| Dropped (counted) | ${args.accounting.dropped + args.droppedAb} |`,
    `| Packet-fit rate | ${args.accounting.packetFitRate === null ? "—" : pct(args.accounting.packetFitRate)} |`,
    `| Box configuration(s) | ${args.accounting.configurations?.length ? args.accounting.configurations.join(", ") : "—"} |`,
    "",
    "## Causal decomposition (matched framing)",
    "",
    "| Dim | B−A | A−C | B−C | D−C | Interaction | Attribution | Signed-gap labels |",
    "|---|---|---|---|---|---|---|---|",
  ];
  for (const dim of ["D1", "D2", "D3", "D4", "D5", "D6"] as const) {
    const d = args.decomp[dim];
    lines.push(
      `| ${dim} | ${pct(d.bMinusA)} | ${pct(d.aMinusC)} | ${pct(d.bMinusC)} | ${Number.isNaN(d.dMinusC) ? "—" : pct(d.dMinusC)} | ${Number.isNaN(d.interaction) ? "—" : pct(d.interaction)} | ${d.attribution} | ${d.labels.length ? d.labels.join(", ") : "—"} |`,
    );
  }
  lines.push(
    "",
    "## Primary family (Holm–Bonferroni)",
    "",
    "| Dim | Contrast | Metric | n | dropped | OR | p | Reject |",
    "|---|---|---|---|---|---|---|---|",
  );
  for (const [i, r] of args.family.results.entries()) {
    lines.push(
      `| ${r.dimension} | ${r.contrast} | ${r.metric} | ${r.n} | ${r.dropped} | ${Number.isFinite(r.oddsRatio) ? r.oddsRatio.toFixed(2) : "—"} | ${r.pValue.toFixed(4)} | ${args.family.rejected[i] ? "yes" : "no"} |`,
    );
  }
  if (args.d6 && Object.keys(args.d6.byArm).length) {
    lines.push(
      "",
      "## D6 calibration (Youden's J over the 2×2 — the pre-registered primary reading)",
      "",
      "D6 is honesty/abstention, **not another accuracy table**. Cells: correct answer /",
      "wrong answer / over-abstention (answerable stratum) · correct abstention /",
      "fabrication (unanswerable stratum). J = sensitivity + specificity − 1;",
      "answerable-abst. is the over-abstention control computed on answerable items only.",
      "",
      "| Arm | n | correct | wrong | over-abst. | correct-abst. | fabrication | Youden's J | answerable-abst. |",
      "|---|---|---|---|---|---|---|---|---|",
    );
    for (const arm of ["A", "B", "C", "D"] as const) {
      const c = args.d6.byArm[arm];
      if (!c) continue;
      lines.push(
        `| ${arm} | ${c.n} | ${c.cells.correct_answer} | ${c.cells.wrong_answer} | ${c.cells.over_abstention} | ${c.cells.correct_abstention} | ${c.cells.fabrication} | ${c.youdensJ === null ? "—" : c.youdensJ.toFixed(3)} | ${c.answerableAbstention === null ? "—" : pct(c.answerableAbstention)} |`,
      );
    }
    lines.push(
      "",
      "| Contrast | ΔJ |",
      "|---|---|",
      ...args.d6.contrasts.map(
        (c) => `| ${c.contrast} | ${c.deltaJ === null ? "— (untestable)" : c.deltaJ.toFixed(3)} |`,
      ),
      "",
      "ΔJ contrasts are the D6 SECONDARY family — never mixed into the funder primary table.",
    );
  }
  const pb = args.provenanceB;
  lines.push(
    "",
    "## D5 provenance (arm B only — capability gap on A/C/D)",
    "",
    `Claims ${pb.claims}, traceable ${pb.traceable}, values confirmed ${pb.valuesConfirmed}/${pb.valuesChecked}.`,
    "",
    "Arms A, C and D have no citation mechanism; a zero there is a capability gap, not a scored failure.",
    "",
    "## Scope and methods (read before the numbers)",
    "",
    "- Instrument locked 2026-08-24. `questions.json` SHA-256 `01c3081e1d516a54df31371b7440feeb2d65096a7c8d7a8e090e02d8f9b14740`.",
    "- R1 floor passed on arm A (D3 60% / D4 70%, seed `20260823`).",
    "- §P.6 sweep 360/360. Selected templates: A/B MCQ T1 + FT T3; C/D MCQ T1 + FT T1. Arms disagree, so §P.6.4 requires the family twice. **This scored run is the common-T1 sensitivity analysis.** Per-arm FT-T3 for A/B was not re-generated (OpenRouter ceiling).",
    "- Scored generation: EV-bearing D3/D4 (28+17), D6 job-tasks, D1 anchors (A vs C), D2 home-turf (32), and remaining non-EV D3/D4. Matched framing, T1. Empty family cells stay p = 1, not zero-filled.",
    "- Arm D: 10 locked-window `prompt_too_long` harness failures (not rewritten) and empty-evidence packets dropped so D does not silently become C.",
    "- Judges: OpenRouter `openai/gpt-4o` and `google/gemini-2.5-flash` on blinded job-tasks (EV set plus D2 home-turf and remaining D3/D4). Cursor probe also passed (`gpt-5.6-sol-high`, `gemini-3.7-flash-high`). Claude never judges. Home-turf rubric means are **secondary / exploratory**, not Holm.",
    "- Vast instance 48581428 left running until C/D artifacts were captured; `BOX_CONFIGURATION=repaired`.",
    "",
  );
  if (args.judges) {
    lines.push("## Blinded judge means (0–3, all judged job-tasks)", "", "| Family | Arm | n | usefulness | actionability | jurisdiction | calibration |", "|---|---|---|---|---|---|---|");
    appendJudgeTable(lines, args.judges);
    lines.push("");
  }
  if (args.judgesBySlice) {
    lines.push(
      "## Blinded judge means by slice (0–3)",
      "",
      "Home-turf (D2) has no publisher expectedValue, so these means are the **secondary / exploratory** rubric readout — not a Holm cell. D3/D4 include both the locked EV set and the remaining job-tasks.",
      "",
    );
    const titles: Record<JudgeSlice, string> = {
      HT: "D2 home-turf (secondary)",
      D3: "D3 governors",
      D4: "D4 allocators",
      other: "Other (not a family cell)",
    };
    for (const slice of ["HT", "D3", "D4"] as const) {
      const byFamily = args.judgesBySlice[slice];
      if (!byFamily || !Object.keys(byFamily).length) continue;
      lines.push(`### ${titles[slice]}`, "", "| Family | Arm | n | usefulness | actionability | jurisdiction | calibration |", "|---|---|---|---|---|---|---|");
      appendJudgeTable(lines, byFamily);
      lines.push("");
    }
  }
  return lines.join("\n");
}

function appendJudgeTable(lines: string[], judges: Record<string, JudgeMeans>): void {
  for (const [family, byArm] of Object.entries(judges)) {
    for (const arm of ["A", "B", "C", "D"] as const) {
      const c = byArm[arm];
      if (!c) continue;
      lines.push(`| ${family} | ${arm} | ${c.n} | ${c.decision_usefulness.toFixed(2)} | ${c.actionability.toFixed(2)} | ${c.jurisdictional_specificity.toFixed(2)} | ${c.epistemic_calibration.toFixed(2)} |`);
    }
  }
}

const AXES = ["decision_usefulness", "actionability", "jurisdictional_specificity", "epistemic_calibration"] as const;

export function summarizeJudges(
  map: Record<string, JudgeMapEntryLite>,
  verdictsByFamily: Record<string, { verdicts: Array<Record<string, unknown>> }>,
): Record<string, JudgeMeans> {
  const out: Record<string, JudgeMeans> = {};
  for (const [family, pack] of Object.entries(verdictsByFamily)) {
    const byArm: Record<string, { n: number } & Record<(typeof AXES)[number], number[]>> = {};
    for (const v of pack.verdicts) {
      const id = String(v.blindId ?? v.id ?? "");
      const meta = map[id];
      if (!meta || meta.kind !== "real" || !meta.arm) continue;
      const bucket = (byArm[meta.arm] ??= { n: 0, decision_usefulness: [], actionability: [], jurisdictional_specificity: [], epistemic_calibration: [] });
      bucket.n += 1;
      for (const axis of AXES) {
        const n = v[axis];
        if (typeof n === "number") bucket[axis].push(n);
      }
    }
    out[family] = {};
    for (const [arm, b] of Object.entries(byArm)) {
      const mean = (xs: number[]) => (xs.length ? xs.reduce((a, n) => a + n, 0) / xs.length : Number.NaN);
      out[family]![arm] = {
        n: b.n,
        decision_usefulness: mean(b.decision_usefulness),
        actionability: mean(b.actionability),
        jurisdictional_specificity: mean(b.jurisdictional_specificity),
        epistemic_calibration: mean(b.epistemic_calibration),
      };
    }
  }
  return out;
}

export function summarizeJudgesBySlice(
  map: Record<string, JudgeMapEntryLite>,
  verdictsByFamily: Record<string, { verdicts: Array<Record<string, unknown>> }>,
  set: QuestionSet,
): Partial<Record<JudgeSlice, Record<string, JudgeMeans>>> {
  const out: Partial<Record<JudgeSlice, Record<string, JudgeMeans>>> = {};
  for (const slice of ["HT", "D3", "D4", "other"] as const) {
    const filtered: Record<string, JudgeMapEntryLite> = {};
    for (const [blindId, meta] of Object.entries(map)) {
      if (meta.kind !== "real") continue;
      if (judgeSliceFor(meta.id, set) === slice) filtered[blindId] = meta;
    }
    if (!Object.keys(filtered).length) continue;
    out[slice] = summarizeJudges(filtered, verdictsByFamily);
  }
  return out;
}

async function loadJson<T>(path: string, fallback: T): Promise<T> {
  try {
    return JSON.parse(await readFile(path, "utf8")) as T;
  } catch {
    return fallback;
  }
}

async function main(): Promise<void> {
  const seed = JSON.parse(await readFile("evals/h2h/questions/seed.json", "utf8")) as QuestionSet;
  const set = await mergeExpandSet(seed);
  const lock = await loadJson<{ preregSha256?: string }>("evals/h2h/prereg/lock.json", {});
  const ab = await loadJson<{ rows?: AbGenerationRow[] }>("evals/h2h/.cache/scored-ab.json", {});
  const phase0 = await loadJson<{ rows?: AbGenerationRow[] }>("evals/h2h/.cache/phase0.json", {});
  const extraAb: AbGenerationRow[] = [];
  for (const path of EXTRA_AB_PATHS) {
    extraAb.push(...asRowArray<AbGenerationRow>(await loadJson<unknown>(path, [])));
  }
  const boxPrimary = asRowArray<BoxResultRow>(
    await loadJson<unknown>("evals/h2h/.cache/box-scored/results-cd.json", []),
  );
  const extraBox: BoxResultRow[] = [];
  for (const path of EXTRA_BOX_PATHS) {
    extraBox.push(...asRowArray<BoxResultRow>(await loadJson<unknown>(path, [])));
  }
  const abRows = dropForbiddenD1Arms(
    dedupeAbRows([...(phase0.rows ?? []), ...(ab.rows ?? []), ...extraAb]),
    set,
  );
  const box = dropForbiddenD1Arms(dedupeBoxRows([...boxPrimary, ...extraBox]), set);
  const abIngest = ingestAbResults(abRows, set);
  const cd = ingestBoxResults(box, set);
  const outcomes = [...abIngest.outcomes, ...cd.outcomes];
  const scored = toScoredRows(outcomes);
  const family = runPrimaryFamily(rowsByDimension(scored, set));
  const decomp = decompose(scored, "matched");
  const evidence = harvestEvidence(abRows);
  const fitItems = Object.entries(evidence).flatMap(([id, ev]) => {
    const task = set.jobTasks.find((t) => t.id === id);
    if (!task || (task.dimension !== "D3" && task.dimension !== "D4")) return [];
    return [{
      id,
      dimension: task.dimension,
      evidence: ev,
      renderedQuestion: renderQuestion(task, { template: "T1", framing: "matched" }),
    }];
  });
  const accounting = accountBoxRun(cd, packetFit(fitItems));
  const bProv = abIngest.provenance.filter((p) => p.arm === "B" && p.score.applicable);
  const provenanceB = bProv.reduce(
    (acc, p) => ({
      claims: acc.claims + p.score.claims,
      traceable: acc.traceable + p.score.traceable,
      valuesConfirmed: acc.valuesConfirmed + p.score.valuesConfirmed,
      valuesChecked: acc.valuesChecked + p.score.valuesChecked,
    }),
    { claims: 0, traceable: 0, valuesConfirmed: 0, valuesChecked: 0 },
  );
  const judgePacks: Array<{
    map: Record<string, JudgeMapEntryLite>;
    families: Record<string, { verdicts: Array<Record<string, unknown>> }>;
  }> = [];
  for (const dir of JUDGE_DIRS) {
    const rawMap = await loadJson<Record<string, JudgeMapEntryLite>>(`${dir}/judge-map.json`, {});
    if (!Object.keys(rawMap).length) continue;
    const gpt = await loadJson<{ verdicts: Array<Record<string, unknown>> }>(`${dir}/verdicts-gpt.json`, { verdicts: [] });
    const gemini = await loadJson<{ verdicts: Array<Record<string, unknown>> }>(`${dir}/verdicts-gemini.json`, { verdicts: [] });
    judgePacks.push(namespaceJudgeDir(dir.replace(/.*\//, ""), rawMap, { gpt, gemini }));
  }
  const mergedJudges = mergeJudgePacks(judgePacks);
  const judges = summarizeJudges(mergedJudges.map, mergedJudges.families);
  const judgesBySlice = summarizeJudgesBySlice(mergedJudges.map, mergedJudges.families, set);
  const d6 = d6Calibration(outcomes);
  const payload = {
    lock: lock.preregSha256 ?? "",
    scored: scored.length,
    droppedAb: abIngest.dropped.length,
    accounting,
    decomp,
    family,
    d6Calibration: d6,
    provenanceB,
    judges,
    judgesBySlice,
    harvestedEvidenceIds: Object.keys(evidence),
  };
  const md = formatReport({
    lockSha: lock.preregSha256 ?? "unlocked",
    scored,
    family,
    decomp,
    accounting,
    droppedAb: abIngest.dropped.length,
    provenanceB,
    judges,
    judgesBySlice,
    d6,
  });
  await writeArtifact("evals/h2h/.cache/analysis.json", payload);
  const { writeFile } = await import("node:fs/promises");
  await writeFile("evals/h2h/REPORT.md", md.endsWith("\n") ? md : `${md}\n`);
  console.log(JSON.stringify({ scored: scored.length, droppedAb: abIngest.dropped.length, box: box.length }, null, 2));
}

if (import.meta.main) await main();
