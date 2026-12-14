/** Export full generation + judge I/O for the decision-maker battery (D3/D4). */
import { readFile, writeFile } from "node:fs/promises";
import {
  asRowArray,
  dedupeAbRows,
  dedupeBoxRows,
  dropForbiddenD1Arms,
  EXTRA_AB_PATHS,
  EXTRA_BOX_PATHS,
  mergeExpandSet,
} from "../analyze.js";
import type { JudgeMapEntry } from "../judge/export.js";
import { stripTells } from "../judge/export.js";
import { INSTRUCTIONS } from "../judge/rubric.js";
import type { AbGenerationRow } from "../analyze.js";
import type { BoxResultRow } from "../orchestrate.js";
import type { Arm, Framing, JobTask, QuestionSet } from "../types.js";

const JUDGE_DIRS = [
  { label: "judge", path: "evals/h2h/.cache/judge" },
  { label: "judge-fill", path: "evals/h2h/.cache/judge-fill" },
  { label: "judge-expand", path: "evals/h2h/.cache/judge-expand" },
] as const;

const OUT = "evals/h2h/paper/TRANSCRIPT-IO.md";
const MAX_CHARS = 24_000;

function isDecisionMaker(t: JobTask): boolean {
  return (t.dimension === "D3" || t.dimension === "D4") && !t.homeTurfSlice;
}

function fence(lang: string, body: string): string {
  const t = body.trim() || "(empty)";
  const clipped = t.length > MAX_CHARS ? `${t.slice(0, MAX_CHARS)}\n\n… [truncated at ${MAX_CHARS} chars]` : t;
  return `\`\`\`${lang}\n${clipped}\n\`\`\``;
}

async function loadJson<T>(path: string, fallback: T): Promise<T> {
  try {
    return JSON.parse(await readFile(path, "utf8")) as T;
  } catch {
    return fallback;
  }
}

type GenCell = { text: string; truncated?: boolean; evidence?: string };

async function loadEvidencePackets(): Promise<Map<string, string>> {
  const paths = [
    "evals/h2h/.cache/box-scored/evidence.json",
    "evals/h2h/.cache/box-d3/evidence.json",
    "evals/h2h/.cache/box-d4/evidence.json",
  ];
  const out = new Map<string, string>();
  for (const path of paths) {
    const raw = await loadJson<Record<string, unknown>>(path, {});
    for (const [id, val] of Object.entries(raw)) {
      if (typeof val === "string") out.set(id, val);
      else if (val != null) out.set(id, JSON.stringify(val));
    }
  }
  return out;
}

async function loadGenerationRows(set: QuestionSet): Promise<Map<string, Partial<Record<`${Arm}:${Framing}`, GenCell>>>> {
  const ab = await loadJson<{ rows?: AbGenerationRow[] }>("evals/h2h/.cache/scored-ab.json", {});
  const phase0 = await loadJson<{ rows?: AbGenerationRow[] }>("evals/h2h/.cache/phase0.json", {});
  const extraAb: AbGenerationRow[] = [];
  for (const path of EXTRA_AB_PATHS) extraAb.push(...asRowArray<AbGenerationRow>(await loadJson(path, [])));
  const abRows = dropForbiddenD1Arms(
    dedupeAbRows([...(phase0.rows ?? []), ...(ab.rows ?? []), ...extraAb]),
    set,
  );

  const extraBox: BoxResultRow[] = [];
  for (const path of EXTRA_BOX_PATHS) {
    extraBox.push(...asRowArray<BoxResultRow>(await loadJson(path, [])));
  }
  const boxPrimary = asRowArray<BoxResultRow>(
    await loadJson("evals/h2h/.cache/box-scored/results-cd.json", []),
  );
  const box = dropForbiddenD1Arms(dedupeBoxRows([...boxPrimary, ...extraBox]), set);
  const evidenceById = await loadEvidencePackets();

  const byItem = new Map<string, Partial<Record<`${Arm}:${Framing}`, GenCell>>>();
  const put = (id: string, arm: Arm, framing: Framing, cell: GenCell) => {
    const row = byItem.get(id) ?? {};
    row[`${arm}:${framing}`] = cell;
    byItem.set(id, row);
  };

  for (const r of abRows) {
    if (r.arm !== "A" && r.arm !== "B") continue;
    put(r.id, r.arm, r.framing ?? "matched", {
      text: r.text ?? "",
      truncated: r.truncated,
    });
  }
  for (const r of box) {
    if (r.arm !== "C" && r.arm !== "D") continue;
    const ev = r.arm === "D" ? evidenceById.get(r.id) : undefined;
    put(r.id, r.arm, r.framing ?? "matched", {
      text: r.text ?? "",
      truncated: r.finishReason === "length",
      evidence: ev,
    });
  }
  return byItem;
}

interface JudgeVerdict {
  blindId: string;
  decision_usefulness: number;
  actionability: number;
  jurisdictional_specificity: number;
  epistemic_calibration: number;
  rationale: string;
}

interface JudgeCell {
  dir: string;
  blindId: string;
  question: string;
  answer: string;
  gpt?: JudgeVerdict;
  gemini?: JudgeVerdict;
}

async function loadJudgeCells(
  tasks: Map<string, JobTask>,
  gen: Map<string, Partial<Record<`${Arm}:${Framing}`, GenCell>>>,
): Promise<Map<string, JudgeCell[]>> {
  const out = new Map<string, JudgeCell[]>();

  for (const { label, path } of JUDGE_DIRS) {
    const map = await loadJson<Record<string, JudgeMapEntry>>(`${path}/judge-map.json`, {});
    if (!Object.keys(map).length) continue;
    const gptPack = await loadJson<{ verdicts?: JudgeVerdict[] }>(`${path}/verdicts-gpt.json`, {});
    const geminiPack = await loadJson<{ verdicts?: JudgeVerdict[] }>(`${path}/verdicts-gemini.json`, {});
    const gptByBlind = new Map((gptPack.verdicts ?? []).map((v) => [v.blindId, v]));
    const gemByBlind = new Map((geminiPack.verdicts ?? []).map((v) => [v.blindId, v]));

    for (const [blindId, meta] of Object.entries(map)) {
      if (meta.kind !== "real") continue;
      const task = tasks.get(meta.id);
      if (!task || !isDecisionMaker(task)) continue;
      const key = `${meta.id}:${meta.arm}:${meta.framing}`;
      const genCell = gen.get(meta.id)?.[`${meta.arm}:${meta.framing}`];
      const question = stripTells(task.question);
      const answer = stripTells(genCell?.text ?? "");
      const cell: JudgeCell = {
        dir: label,
        blindId,
        question,
        answer,
        gpt: gptByBlind.get(blindId),
        gemini: gemByBlind.get(blindId),
      };
      const list = out.get(key) ?? [];
      list.push(cell);
      out.set(key, list);
    }
  }
  return out;
}

function fmtVerdict(v: JudgeVerdict | undefined): string {
  if (!v) return "_No verdict on disk._";
  return fence(
    "json",
    JSON.stringify(
      {
        decision_usefulness: v.decision_usefulness,
        actionability: v.actionability,
        jurisdictional_specificity: v.jurisdictional_specificity,
        epistemic_calibration: v.epistemic_calibration,
        rationale: v.rationale,
      },
      null,
      2,
    ),
  );
}

function evLine(task: JobTask): string {
  const ev = task.expectedValues[0];
  if (!ev) return "";
  return ` · EV ${ev.value} (${ev.primarySource.publisher} ${ev.primarySource.seriesId}, ${ev.year})`;
}

export async function buildTranscriptIo(): Promise<string> {
  const seed = JSON.parse(await readFile("evals/h2h/questions/seed.json", "utf8")) as QuestionSet;
  const set = await mergeExpandSet(seed);
  const tasks = new Map(set.jobTasks.filter(isDecisionMaker).map((t) => [t.id, t]));
  const gen = await loadGenerationRows(set);
  const evidenceById = await loadEvidencePackets();
  const judges = await loadJudgeCells(tasks, gen);

  const ids = [...tasks.keys()].sort();
  const lines: string[] = [
    "# Head-to-head eval — full inputs & outputs (decision-maker battery)",
    "",
    "_Scope: D3/D4 job tasks excluding home-turf (locked instrument + expanded battery). Generation arms A–D where present on disk; judge I/O from blinded bundles (GPT + Gemini). D1/D2/D6 transcripts live under `evals/h2h/.cache/` but are omitted here._",
    "",
    "## Table of contents",
    "",
    "1. [Judge instructions (shared prompt)](#judge-instructions-shared-prompt)",
    "2. [Generation I/O (question → answers per arm)](#generation-io)",
    "3. [Judge I/O (blinded Q&A → reviewer scores)](#judge-io)",
    "",
    "---",
    "",
    "## Judge instructions (shared prompt)",
    "",
    "Every judge bundle opens with this block, then one `[item-XXX]` section per row.",
    "",
    fence("text", INSTRUCTIONS),
    "",
    "---",
    "",
    "## Generation I/O",
    "",
  ];

  for (const id of ids) {
    const task = tasks.get(id)!;
    const cells = gen.get(id) ?? {};
    lines.push(`### \`${id}\` · ${task.dimension} · ${task.lang}${evLine(task)}`, "");
    lines.push("**Question**", "", fence("text", task.question), "");

    const arms: Array<{ arm: Arm; label: string; extra?: string }> = [
      { arm: "A", label: "Arm A — bare Claude Sonnet 4.6" },
      { arm: "B", label: "Arm B — Futuros (corpus + tools)" },
      { arm: "C", label: "Arm C — Latam-GPT (no evidence packet)" },
      { arm: "D", label: "Arm D — Latam-GPT + evidence packet" },
    ];
    for (const { arm, label } of arms) {
      const matched = cells[`${arm}:matched`];
      const native = cells[`${arm}:native`];
      const cell = matched ?? native;
      if (!cell?.text?.trim()) {
        if (arm === "D" && evidenceById.has(id)) {
          lines.push(`**${label} — evidence packet (input; generation missing or empty)**`, "", fence("text", evidenceById.get(id)!), "");
        } else {
          lines.push(`**${label}**`, "", "_Not generated or empty on disk._", "");
        }
        continue;
      }
      const framing = matched ? "matched" : "native";
      const trunc = cell.truncated ? " · truncated" : "";
      lines.push(`**${label}** (_framing: ${framing}${trunc}_)`, "", fence("text", cell.text), "");
      if (arm === "D" && (cell.evidence?.trim() || evidenceById.has(id))) {
        lines.push("**Arm D evidence packet (input)**", "", fence("text", cell.evidence ?? evidenceById.get(id)!), "");
      }
    }
    lines.push("");
  }

  lines.push("---", "", "## Judge I/O", "", "_Judges see stripped/blinded text (no arm labels). Scores are exploratory rubric v2, 0–3 per axis._", "");

  for (const id of ids) {
    const task = tasks.get(id)!;
    for (const arm of ["A", "B", "C", "D"] as const) {
      for (const framing of ["matched", "native"] as const) {
        const key = `${id}:${arm}:${framing}`;
        const judgeRows = judges.get(key);
        const genCell = gen.get(id)?.[`${arm}:${framing}`];
        if (!judgeRows?.length && !genCell?.text?.trim()) continue;
        lines.push(
          `### Judge · \`${id}\` · arm ${arm} · ${framing}`,
          "",
          `Task: ${task.dimension} · ${task.lang}${evLine(task)}`,
          "",
        );
        if (!judgeRows?.length) {
          lines.push("_No judge bundle row for this cell (not judged or missing map)._", "");
          continue;
        }
        for (const j of judgeRows) {
          lines.push(`#### Bundle \`${j.dir}\` · blind id \`${j.blindId}\``, "");
          lines.push("**Input shown to judge**", "", fence("text", `[${j.blindId}]\nPregunta: ${j.question}\nRespuesta: ${j.answer}`), "");
          lines.push("**GPT reviewer output**", "", fmtVerdict(j.gpt), "");
          lines.push("**Gemini reviewer output**", "", fmtVerdict(j.gemini), "");
        }
      }
    }
  }

  lines.push(
    "---",
    "",
    `_Generated by \`bun evals/h2h/paper/export-transcript-io.ts\` · ${ids.length} items · ${gen.size} items with ≥1 generation cell · ${[...judges.keys()].length} judged cells_`,
    "",
  );
  return lines.join("\n");
}

async function main(): Promise<void> {
  const md = await buildTranscriptIo();
  await writeFile(OUT, md.endsWith("\n") ? md : `${md}\n`);
  const bytes = Buffer.byteLength(md, "utf8");
  console.log(JSON.stringify({ wrote: OUT, bytes, kb: Math.round(bytes / 1024) }, null, 2));
}

if (import.meta.main) await main();
