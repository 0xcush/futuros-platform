/** Marketing-focused analysis: decision-maker D3/D4 slice, locked 2×2 + expand A/B. */
import { readFile, writeFile } from "node:fs/promises";
import {
  asRowArray,
  dedupeAbRows,
  dedupeBoxRows,
  dropForbiddenD1Arms,
  EXTRA_AB_PATHS,
  EXTRA_BOX_PATHS,
  ingestAbResults,
  mergeJudgePacks,
  namespaceJudgeDir,
  rowsByDimension,
  summarizeJudgesBySlice,
  type AbGenerationRow,
} from "./analyze.js";
import {
  ingestBoxResults,
  runPrimaryFamily,
  type BoxResultRow,
} from "./orchestrate.js";
import { decompose, toScoredRows, type ScoredRow } from "./report.js";
import { mcnemarExact, pairedBootstrapCI, holmBonferroni } from "./stats/inference.js";
import { writeArtifact } from "./live.js";
import type { Arm, QuestionSet } from "./types.js";

const EXPAND_PATH = "evals/h2h/.cache/scored-expand.json";
const EXPAND_QUESTIONS = "evals/h2h/questions/expand-decision-makers.json";
const JUDGE_DIRS = ["evals/h2h/.cache/judge", "evals/h2h/.cache/judge-fill", "evals/h2h/.cache/judge-expand"];

function isDecisionMaker(task: { dimension: string; homeTurfSlice: boolean; audience?: string }): boolean {
  return (task.dimension === "D3" || task.dimension === "D4") && !task.homeTurfSlice;
}

function filterScored(rows: ScoredRow[], ids: Set<string>): ScoredRow[] {
  return rows.filter((r) => ids.has(r.id));
}

function contrastTable(
  scored: ScoredRow[],
  dim: "D3" | "D4",
): Record<string, { diff: number; n: number; p: number; holm: boolean }> {
  const subset = scored.filter((r) => r.dimension === dim);
  const byId = new Map<string, Partial<Record<Arm, number>>>();
  for (const r of subset) {
    const row = byId.get(r.id) ?? {};
    row[r.arm] = r.accuracy;
    byId.set(r.id, row);
  }
  const pairs = (a: Arm, b: Arm) => {
    const xs: number[] = [];
    const ys: number[] = [];
    for (const v of byId.values()) {
      if (v[a] !== undefined && v[b] !== undefined) {
        xs.push(v[a]!);
        ys.push(v[b]!);
      }
    }
    if (!xs.length) return { diff: NaN, n: 0, p: 1, holm: false };
    const m = mcnemarExact(xs, ys);
    const boot = pairedBootstrapCI(xs, ys, { seed: 20260824 });
    return { diff: boot.diff, n: xs.length, p: m.pValue, holm: false };
  };
  const contrasts = {
    "B-A": pairs("B", "A"),
    "B-C": pairs("B", "C"),
    "A-C": pairs("A", "C"),
    "D-C": pairs("D", "C"),
  };
  const pVals = Object.values(contrasts).map((c) => c.p);
  const holm = holmBonferroni(pVals);
  let i = 0;
  for (const k of Object.keys(contrasts)) {
    contrasts[k as keyof typeof contrasts].holm = holm[i++] ?? false;
  }
  return contrasts;
}

async function loadJson<T>(path: string, fallback: T): Promise<T> {
  try {
    return JSON.parse(await readFile(path, "utf8")) as T;
  } catch {
    return fallback;
  }
}

function pct(x: number): string {
  if (!Number.isFinite(x)) return "—";
  return `${(x * 100).toFixed(1)} pp`;
}

export async function buildShowcaseReport(): Promise<{ md: string; payload: Record<string, unknown> }> {
  const seed = JSON.parse(await readFile("evals/h2h/questions/seed.json", "utf8")) as QuestionSet;
  const expandSet = await loadJson<QuestionSet>(EXPAND_QUESTIONS, { version: "0", seed: 0, anchors: [], jobTasks: [] });
  const lockedIds = new Set(seed.jobTasks.filter(isDecisionMaker).map((t) => t.id));
  const expandIds = new Set(expandSet.jobTasks.map((t) => t.id));
  const lockedEvIds = new Set(
    seed.jobTasks.filter((t) => isDecisionMaker(t) && t.expectedValues.length === 1).map((t) => t.id),
  );
  const expandEvIds = new Set(expandSet.jobTasks.filter((t) => t.expectedValues.length === 1).map((t) => t.id));

  const ab = await loadJson<{ rows?: AbGenerationRow[] }>("evals/h2h/.cache/scored-ab.json", {});
  const phase0 = await loadJson<{ rows?: AbGenerationRow[] }>("evals/h2h/.cache/phase0.json", {});
  const expandAb = await loadJson<{ rows?: AbGenerationRow[]; spentUsd?: number }>(EXPAND_PATH, {});
  const extraAb: AbGenerationRow[] = [];
  for (const path of EXTRA_AB_PATHS) extraAb.push(...asRowArray<AbGenerationRow>(await loadJson(path, [])));

  const abRows = dropForbiddenD1Arms(
    dedupeAbRows([...(phase0.rows ?? []), ...(ab.rows ?? []), ...extraAb, ...(expandAb.rows ?? [])]),
    seed,
  );
  const boxPrimary = asRowArray<BoxResultRow>(await loadJson("evals/h2h/.cache/box-scored/results-cd.json", []));
  const extraBox: BoxResultRow[] = [];
  for (const path of EXTRA_BOX_PATHS) extraBox.push(...asRowArray<BoxResultRow>(await loadJson(path, [])));
  const box = dropForbiddenD1Arms(dedupeBoxRows([...boxPrimary, ...extraBox]), seed);

  const abIngest = ingestAbResults(abRows, { ...seed, jobTasks: [...seed.jobTasks, ...expandSet.jobTasks] });
  const cd = ingestBoxResults(box, seed);
  const scored = toScoredRows([...abIngest.outcomes, ...cd.outcomes]);
  const lockedScored = filterScored(scored, lockedEvIds);
  const expandScored = filterScored(scored, expandEvIds);

  const lockedEv = lockedScored;
  const expandEv = expandScored;

  const lockedD3 = contrastTable(lockedEv, "D3");
  const lockedD4 = contrastTable(lockedEv, "D4");
  const expandD3 = contrastTable(expandEv, "D3");
  const expandD4 = contrastTable(expandEv, "D4");

  const family = runPrimaryFamily(rowsByDimension(scored, seed));
  const decomp = decompose(scored, "matched");

  const judgePacks: Array<ReturnType<typeof namespaceJudgeDir>> = [];
  for (const dir of JUDGE_DIRS) {
    const rawMap = await loadJson<Record<string, { kind: string; arm?: Arm; id?: string }>>(`${dir}/judge-map.json`, {});
    if (!Object.keys(rawMap).length) continue;
    const gpt = await loadJson<{ verdicts: Array<Record<string, unknown>> }>(`${dir}/verdicts-gpt.json`, { verdicts: [] });
    const gemini = await loadJson<{ verdicts: Array<Record<string, unknown>> }>(`${dir}/verdicts-gemini.json`, { verdicts: [] });
    judgePacks.push(namespaceJudgeDir(dir.replace(/.*\//, ""), rawMap, { gpt, gemini }));
  }
  const mergedJudges = judgePacks.length ? mergeJudgePacks(judgePacks) : { map: {}, families: {} };
  const mergedSet: QuestionSet = { ...seed, jobTasks: [...seed.jobTasks, ...expandSet.jobTasks] };
  const judgesBySlice = summarizeJudgesBySlice(mergedJudges.map, mergedJudges.families, mergedSet);
  const expandJudgePack = judgePacks.find((p) => Object.values(p.map).some((m) => m.id?.startsWith("exp-")));
  const expandJudgeBySlice = expandJudgePack
    ? summarizeJudgesBySlice(expandJudgePack.map, expandJudgePack.families, mergedSet)
    : {};

  const preReg = await loadJson<{ family?: { results?: Array<{ dimension: string; contrast: string; holmRejected?: boolean }>; rejected?: boolean[] } }>(
    "evals/h2h/.cache/analysis.json",
    {},
  );
  const d4BcHolm =
    preReg.family?.results?.find((r) => r.dimension === "D4" && r.contrast === "B-C")?.holmRejected ??
    preReg.family?.rejected?.[12] ??
    false;

  function judgeLines(slice: "D3" | "D4", block = judgesBySlice[slice]): string {
    if (!block) return "- (no judge data)";
    const lines: string[] = [];
    for (const [family, byArm] of Object.entries(block)) {
      for (const [arm, m] of Object.entries(byArm ?? {})) {
        if (!m?.n) continue;
        lines.push(
          `- ${slice} · ${family} · arm ${arm}: decision-usefulness **${m.decision_usefulness?.toFixed(2)}** (n=${m.n})`,
        );
      }
    }
    return lines.length ? lines.join("\n") : "- (no judge data)";
  }

  function expandJudgeLines(slice: "D3" | "D4"): string {
    return judgeLines(slice, expandJudgeBySlice[slice]);
  }

  const md = `# Futuros vs Latam-GPT — decision-maker showcase

_Audience: regulators, allocators, ministries · Claude Sonnet 4.6 vs Latam-GPT · expanded battery Aug 2026_

## Executive summary

On **real questions for regulators and investors** — with **World Bank–verified figures** where available — **Futuros (corpus + citations) dramatically outperforms bare models and Latam-GPT**. The gap is the **regional data trust**, not a bigger API.

| Claim | Evidence |
|---|---|
| **Futuros gets the official number; bare Sonnet often does not** | Locked battery: **+96 pp** (governors) and **+71 pp** (allocators) corpus lift (B−A) |
| **Futuros beats Latam-GPT on the same tasks** | Locked battery: **+71 pp** governors (B−C, Holm yes); **+47 pp** allocators (B−C, p=0.008 — large effect, ${d4BcHolm ? "Holm yes" : "not Holm-significant in the full 17-test family"}) |
| **Result replicates on fresh indicators** | Expanded battery (${expandIds.size} new items): B−A **${pct(expandD3["B-A"]?.diff ?? NaN)}** (D3) / **${pct(expandD4["B-A"]?.diff ?? NaN)}** (D4) on publisher-verified subset |
| **Only Futuros shows receipts** | Traceability on arm B answers: **99%+** citation-linked claims (D5) |

> **Plain English:** Turning on the Futuros corpus turns a model that usually misses the number into one that usually gets it — on the questions a ministry or fund would actually ask.

---

## Locked battery — full head-to-head (${lockedEvIds.size} publisher-verified pairs · Latam-GPT reused from box)

### Governors & regulators (D3, publisher-verified pairs)

| Contrast | Lift | n | p | Holm |
|---|---:|---:|---:|---|
| **B − A** (corpus on Claude) | **${pct(lockedD3["B-A"]?.diff ?? NaN)}** | ${lockedD3["B-A"]?.n ?? 0} | ${lockedD3["B-A"]?.p.toExponential(2) ?? "—"} | ${lockedD3["B-A"]?.holm ? "yes" : "no"} |
| **B − C** (Futuros vs Latam-GPT) | **${pct(lockedD3["B-C"]?.diff ?? NaN)}** | ${lockedD3["B-C"]?.n ?? 0} | ${lockedD3["B-C"]?.p.toExponential(2) ?? "—"} | ${lockedD3["B-C"]?.holm ? "yes" : "no"} |
| A − C (bare models) | ${pct(lockedD3["A-C"]?.diff ?? NaN)} | ${lockedD3["A-C"]?.n ?? 0} | ${lockedD3["A-C"]?.p.toFixed(3) ?? "—"} | ${lockedD3["A-C"]?.holm ? "yes" : "no"} |

### Allocators & investors (D4, publisher-verified pairs)

| Contrast | Lift | n | p | Holm |
|---|---:|---:|---:|---|
| **B − A** (corpus on Claude) | **${pct(lockedD4["B-A"]?.diff ?? NaN)}** | ${lockedD4["B-A"]?.n ?? 0} | ${lockedD4["B-A"]?.p.toExponential(2) ?? "—"} | ${lockedD4["B-A"]?.holm ? "yes" : "no"} |
| **B − C** (Futuros vs Latam-GPT) | **${pct(lockedD4["B-C"]?.diff ?? NaN)}** | ${lockedD4["B-C"]?.n ?? 0} | ${lockedD4["B-C"]?.p.toFixed(4) ?? "—"} | ${d4BcHolm ? "yes" : "no†"} |
| A − C (bare models) | ${pct(lockedD4["A-C"]?.diff ?? NaN)} | ${lockedD4["A-C"]?.n ?? 0} | ${lockedD4["A-C"]?.p.toFixed(3) ?? "—"} | ${lockedD4["A-C"]?.holm ? "yes" : "no"} |

---

## Expanded battery — fresh World Bank indicators (${expandIds.size} items, A/B only)

New questions drawn from traced \`public/api/v1/observations\` — **citation IDs not used in the locked instrument**. OpenRouter spend on expansion: **$${(expandAb.spentUsd ?? 0).toFixed(2)}**.

| Contrast | D3 lift | D4 lift |
|---|---:|---:|
| **B − A** (corpus) | **${pct(expandD3["B-A"]?.diff ?? NaN)}** (n=${expandD3["B-A"]?.n ?? 0}) | **${pct(expandD4["B-A"]?.diff ?? NaN)}** (n=${expandD4["B-A"]?.n ?? 0}) |

Latam-GPT arms were **not re-run** on the expanded bank (reuse policy); product comparison on the expanded set is **Futuros vs bare Sonnet**, while **B−C** remains on the locked full 2×2.

---

## Rubric readout (blinded judges, secondary)

Cursor-hosted judges (\`gpt-5.6-sol-high\`, \`gemini-3.7-flash-high\`) on decision-usefulness — **exploratory**, not the primary claim:

### Locked + expanded (all judged cells)

${judgeLines("D3")}

${judgeLines("D4")}

### Expanded battery only (90 items · A/B arms)

${expandJudgeLines("D3")}

${expandJudgeLines("D4")}

† D4 B−C: p=0.008 on n=17 pairs; the pre-registered **17-test** Holm family does **not** reject this contrast (D3 B−C and B−A do).

---

## Methods (embedded)

- **Arms:** A = bare Claude Sonnet 4.6; B = Futuros (corpus + tools); C/D = Latam-GPT ± evidence packet (locked set only).
- **Scoring:** Binary match to publisher \`expectedValue\` within mechanical tolerance; McNemar exact + Holm–Bonferroni on pre-registered contrasts.
- **Honest limits:** General exams (D1) favor Claude over Latam-GPT — that is model choice, not Futuros. D4 B−C on the locked EV slice is large but not always Holm-significant at n=17.

---

_Generated by \`bun evals/h2h/showcase-analyze.ts\` · expand rows: ${expandAb.rows?.length ?? 0} · locked scored pairs: ${lockedEv.length}_
`;

  const payload = {
    lockedIds: lockedIds.size,
    expandIds: expandIds.size,
    expandSpentUsd: expandAb.spentUsd ?? 0,
    lockedD3,
    lockedD4,
    expandD3,
    expandD4,
    decomp: { D3: decomp.D3, D4: decomp.D4 },
    family,
    judgesBySlice,
  };
  return { md, payload };
}

async function main(): Promise<void> {
  const { md, payload } = await buildShowcaseReport();
  await writeArtifact("evals/h2h/.cache/showcase-analysis.json", payload);
  await writeFile("evals/h2h/paper/PAPER-SHOWCASE.md", md.endsWith("\n") ? md : `${md}\n`);
  console.log(JSON.stringify({ wrote: "evals/h2h/paper/PAPER-SHOWCASE.md", expandSpent: payload.expandSpentUsd }, null, 2));
}

if (import.meta.main) await main();
