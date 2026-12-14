/** §P.6 robustness sweep: 3 templates × 30 items × 4 arms.
 *  Default is a dry run that prints the draw. Generation is spend-gated.
 *  `--live` generates A/B via runArm. C/D are recorded as needs-box. */
import { readFile } from "node:fs/promises";
import type { RunChatDeps } from "../../server/chat/handler.js";
import { runArm } from "./arms/ab.js";
import { assertSpendAllowed, defaultData, flagValue, resolveLiveApiKey, writeArtifact } from "./live.js";
import { ANCHOR_SEED, fisherYates, mulberry32 } from "./questions/rng.js";
import { isMcqItem, renderQuestion, type TemplateId } from "./questions/render-p2.js";
import { MATCHED_ANSWER_TOKENS } from "./score/packet-fit.js";
import { scoreAnchor, scoreItem, statedOptionLetters } from "./score/accuracy.js";
import { materialFigures } from "../../server/chat/faithfulness.js";
import type { AnchorItem, Arm, JobTask, QuestionSet } from "./types.js";

export const SWEEP_ARTIFACT = "evals/h2h/.cache/robustness-sweep.json";

export const SWEEP_TEMPLATES = ["T1", "T2", "T3"] as const;
export const SWEEP_ARMS = ["A", "B", "C", "D"] as const;

export interface SweepDraw {
  anchors: AnchorItem[];
  jobTasks: JobTask[];
}

export function drawSweep(set: QuestionSet, seed = ANCHOR_SEED): SweepDraw {
  const take = <T extends { id: string }>(pool: T[], n: number): T[] => {
    const sorted = pool.slice().sort((a, b) => (a.id < b.id ? -1 : 1));
    if (sorted.length < n) throw new Error(`sweep: need ${n} from ${sorted.length}`);
    return fisherYates(sorted, mulberry32(seed)).slice(0, n);
  };
  const d1 = set.anchors.filter((a) => a.dimension === "D1");
  const d2 = set.anchors.filter((a) => a.dimension === "D2");
  const byDim = (d: JobTask["dimension"]) => set.jobTasks.filter((t) => t.dimension === d);
  return {
    anchors: [...take(d1, 5), ...take(d2, 5)],
    jobTasks: [...take(byDim("D3"), 10), ...take(byDim("D4"), 5), ...take(byDim("D6"), 5)],
  };
}

export function sweepPlan(draw: SweepDraw): { generations: number; rows: { id: string; template: string; arm: string }[] } {
  const items = [...draw.anchors, ...draw.jobTasks];
  const rows: { id: string; template: string; arm: string }[] = [];
  for (const template of SWEEP_TEMPLATES) {
    for (const item of items) {
      for (const arm of SWEEP_ARMS) rows.push({ id: item.id, template, arm });
    }
  }
  return { generations: rows.length, rows };
}

export interface SweepRowResult {
  id: string;
  template: TemplateId;
  arm: Arm;
  status: "generated" | "needs-box";
  text?: string;
  truncated?: boolean;
}

export async function generateSweep(opts: {
  items: readonly (AnchorItem | JobTask)[];
  templates?: readonly TemplateId[];
  arms?: readonly Arm[];
  apiKey: string;
  data: RunChatDeps["data"];
  createClient?: RunChatDeps["createClient"];
}): Promise<SweepRowResult[]> {
  const templates = opts.templates ?? SWEEP_TEMPLATES;
  const arms = opts.arms ?? SWEEP_ARMS;
  const out: SweepRowResult[] = [];
  for (const template of templates) {
    for (const item of opts.items) {
      for (const arm of arms) {
        if (arm === "C" || arm === "D") {
          out.push({ id: item.id, template, arm, status: "needs-box" });
          continue;
        }
        const question = renderQuestion(item, { template, framing: "matched" });
        const r = await runArm({
          arm,
          framing: "matched",
          question,
          lang: item.lang,
          apiKey: opts.apiKey,
          data: opts.data,
          createClient: opts.createClient,
          maxTokens: MATCHED_ANSWER_TOKENS,
        });
        out.push({
          id: item.id,
          template,
          arm,
          status: "generated",
          text: r.text,
          truncated: r.truncated,
        });
        console.error(`sweep ${out.filter((x) => x.status === "generated").length} ${item.id} ${template} ${arm}`);
      }
    }
  }
  return out;
}

export function mcqParsed(answer: string, item: AnchorItem): boolean {
  const trimmed = answer.trim();
  if (/^\(?[A-J]\)?[.):]?$/i.test(trimmed)) return true;
  if (statedOptionLetters(trimmed, item.choices.length).size === 1) return true;
  const lower = trimmed.toLowerCase();
  return item.choices.filter((c) => lower.includes(c.toLowerCase())).length === 1;
}

export function ftUnparsed(answer: string, item: JobTask): boolean {
  const ev = item.expectedValues[0];
  if (!ev) return false;
  return materialFigures(answer).length === 0;
}

export interface SweepCell {
  accuracy: number | null;
  n: number;
  unparsed: number;
  unparsedRate: number;
  meanLen: number;
}

export function scoreSweep(
  rows: readonly SweepRowResult[],
  items: readonly (AnchorItem | JobTask)[],
): Record<Arm, Record<TemplateId, { mcq: SweepCell; ft: SweepCell }>> {
  const byId = new Map(items.map((i) => [i.id, i]));
  const empty = (): SweepCell => ({ accuracy: null, n: 0, unparsed: 0, unparsedRate: 0, meanLen: 0 });
  const out = {} as Record<Arm, Record<TemplateId, { mcq: SweepCell; ft: SweepCell }>>;
  for (const arm of SWEEP_ARMS) {
    out[arm] = { T1: { mcq: empty(), ft: empty() }, T2: { mcq: empty(), ft: empty() }, T3: { mcq: empty(), ft: empty() } };
  }
  const buckets = new Map<string, { acc: number[]; unparsed: number; lens: number[] }>();
  const key = (arm: Arm, template: TemplateId, kind: "mcq" | "ft") => `${arm}:${template}:${kind}`;
  const bucket = (arm: Arm, template: TemplateId, kind: "mcq" | "ft") => {
    const k = key(arm, template, kind);
    if (!buckets.has(k)) buckets.set(k, { acc: [], unparsed: 0, lens: [] });
    return buckets.get(k)!;
  };
  for (const row of rows) {
    if (row.status !== "generated" || row.text === undefined) continue;
    const item = byId.get(row.id);
    if (!item) continue;
    if (isMcqItem(item)) {
      const b = bucket(row.arm, row.template, "mcq");
      b.acc.push(scoreAnchor(row.text, item) ? 1 : 0);
      if (!mcqParsed(row.text, item)) b.unparsed++;
      b.lens.push(row.text.length);
    } else {
      const task = item as JobTask;
      const ev = task.expectedValues[0];
      const b = bucket(row.arm, row.template, "ft");
      if (ev) b.acc.push(scoreItem(row.text, ev).correct === 1 ? 1 : 0);
      if (ftUnparsed(row.text, task)) b.unparsed++;
      b.lens.push(row.text.length);
    }
  }
  for (const arm of SWEEP_ARMS) {
    for (const template of SWEEP_TEMPLATES) {
      for (const kind of ["mcq", "ft"] as const) {
        const b = buckets.get(key(arm, template, kind));
        const cell = b
          ? {
              accuracy: b.acc.length ? b.acc.reduce((a, n) => a + n, 0) / b.acc.length : null,
              n: b.acc.length,
              unparsed: b.unparsed,
              unparsedRate: b.lens.length ? b.unparsed / b.lens.length : 0,
              meanLen: b.lens.length ? b.lens.reduce((a, n) => a + n, 0) / b.lens.length : 0,
            }
          : empty();
        out[arm][template][kind] = cell;
      }
    }
  }
  return out;
}

export function selectTemplate(cells: Record<TemplateId, SweepCell>): TemplateId {
  const ranked = [...SWEEP_TEMPLATES].sort((a, b) => {
    const ca = cells[a];
    const cb = cells[b];
    const accA = ca.accuracy ?? -1;
    const accB = cb.accuracy ?? -1;
    if (accA !== accB) return accB - accA;
    if (ca.unparsedRate !== cb.unparsedRate) return ca.unparsedRate - cb.unparsedRate;
    if (ca.meanLen !== cb.meanLen) return ca.meanLen - cb.meanLen;
    return a.localeCompare(b);
  });
  return ranked[0]!;
}

function pct(n: number | null): string {
  return n === null ? "—" : `${Math.round(n * 1000) / 10}%`;
}

export function formatP65(scored: ReturnType<typeof scoreSweep>): string {
  const row = (kind: "mcq" | "ft", template: TemplateId, label: string) => {
    const cells = SWEEP_ARMS.map((arm) => pct(scored[arm][template][kind].accuracy)).join(" | ");
    return `| ${label} | ${template} | ${cells} |`;
  };
  const unp = SWEEP_ARMS.map((arm) => {
    let u = 0;
    let n = 0;
    for (const t of SWEEP_TEMPLATES) {
      u += scored[arm][t].mcq.unparsed + scored[arm][t].ft.unparsed;
      n += scored[arm][t].mcq.n + scored[arm][t].ft.n;
    }
    return n ? pct(u / n) : "—";
  }).join(" | ");
  return [
    "| Item type | Template | Arm A | Arm B | Arm C | Arm D |",
    "|---|---|---|---|---|---|",
    row("mcq", "T1", "MCQ (n=10)"),
    row("mcq", "T2", "MCQ (n=10)"),
    row("mcq", "T3", "MCQ (n=10)"),
    row("ft", "T1", "Free-text (EV-bearing)"),
    row("ft", "T2", "Free-text (EV-bearing)"),
    row("ft", "T3", "Free-text (EV-bearing)"),
    `| Unparsed rate, all templates | — | ${unp} |`,
  ].join("\n");
}

export function formatP66(scored: ReturnType<typeof scoreSweep>): string {
  const lines = [
    "| Arm | MCQ template | Free-text template |",
    "|---|---|---|",
  ];
  const mcqs: string[] = [];
  const fts: string[] = [];
  for (const arm of SWEEP_ARMS) {
    const mcq = selectTemplate({ T1: scored[arm].T1.mcq, T2: scored[arm].T2.mcq, T3: scored[arm].T3.mcq });
    const ft = selectTemplate({ T1: scored[arm].T1.ft, T2: scored[arm].T2.ft, T3: scored[arm].T3.ft });
    mcqs.push(mcq);
    fts.push(ft);
    lines.push(`| ${arm} | ${mcq} | ${ft} |`);
  }
  if (new Set(mcqs).size > 1 || new Set(fts).size > 1) {
    lines.push("");
    lines.push(
      "Arms do not all select the same template. Per §P.6.4 the 17-test primary family is reported twice: once under each arm's selected template (the pre-registered primary) and once under the common template T1 (labelled sensitivity analysis).",
    );
  }
  return lines.join("\n");
}

export function ingestBoxSweep(
  existing: SweepRowResult[],
  boxRows: readonly { id: string; arm: Arm; text: string }[],
  template: TemplateId,
): SweepRowResult[] {
  const next = existing.filter((r) => !(r.template === template && (r.arm === "C" || r.arm === "D")));
  for (const row of boxRows) {
    if (row.arm !== "C" && row.arm !== "D") continue;
    next.push({ id: row.id, template, arm: row.arm, status: "generated", text: row.text });
  }
  return next;
}

async function main(): Promise<void> {
  const live = process.argv.includes("--live");
  if (live) assertSpendAllowed("robustness-sweep");
  const set = JSON.parse(await readFile("evals/h2h/questions/seed.json", "utf8")) as QuestionSet;
  const draw = drawSweep(set);
  const plan = sweepPlan(draw);
  console.log(
    JSON.stringify(
      {
        live,
        anchors: draw.anchors.map((a) => a.id),
        jobTasks: draw.jobTasks.map((t) => t.id),
        generations: plan.generations,
      },
      null,
      2,
    ),
  );
  if (!live) {
    console.log("dry-run only — 360 generations not sent. Fill §P.6.5/§P.6.6 after the live sweep.");
    return;
  }
  const arms: Arm[] = process.argv.includes("--a-only")
    ? ["A"]
    : process.argv.includes("--b-only")
      ? ["B"]
      : process.argv.includes("--ab-only")
        ? ["A", "B"]
        : [...SWEEP_ARMS];
  const items = [...draw.anchors, ...draw.jobTasks];
  const rows = await generateSweep({
    items,
    arms,
    apiKey: resolveLiveApiKey(),
    data: defaultData(),
  });
  const path = flagValue(process.argv, "--out") ?? SWEEP_ARTIFACT;
  await writeArtifact(path, {
    kind: "robustness-sweep",
    framing: "matched",
    seed: ANCHOR_SEED,
    generations: plan.generations,
    generated: rows.filter((r) => r.status === "generated").length,
    needsBox: rows.filter((r) => r.status === "needs-box").length,
    rows,
  });
  console.log(JSON.stringify({
    artifact: path,
    generated: rows.filter((r) => r.status === "generated").length,
    needsBox: rows.filter((r) => r.status === "needs-box").length,
  }, null, 2));
}

if (import.meta.main) await main();
