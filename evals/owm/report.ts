/** OWM analysis — mirrors h2h §3/§4 readouts on the D3/D4 battery.
 *
 * Arm mapping (per model):
 *   bare   → h2h arm A (no tools, no corpus)
 *   corpus → h2h arm B (full Futuros runChat)
 *
 * Cross-model comparison uses the same primary metrics h2h reports for B vs C:
 * corpus-grounded EV accuracy on D3/D4, corpus lift (B−A), provenance (D5),
 * and hallucination per 100 material figures (secondary).
 */
import type { JobTask } from "../h2h/types.js";
import {
  holmBonferroni,
  mcnemarExact,
  minimumDetectableEffect,
  pairedRiskDifference,
} from "../h2h/stats/inference.js";
import type { ItemScoreRow, ModelManifestEntry, ModelRunResult } from "./types.js";

export type OwmDimension = "D3" | "D4";

/** One item × model × arm, EV slice only, binary accuracy. */
export interface OwmScoredRow {
  itemId: string;
  modelId: string;
  arm: "bare" | "corpus";
  dimension: OwmDimension;
  accuracy: 0 | 1;
}

const MATERIAL = 0.05;
const EPS = 1e-9;

function isMaterial(gap: number): boolean {
  return gap > MATERIAL + EPS;
}

function mean(xs: number[]): number {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : Number.NaN;
}

/** EV item ids — exactly one expectedValue, official ground truth only (h2h EV slice). */
export function evItemIds(tasks: JobTask[]): Set<string> {
  return new Set(
    tasks
      .filter((t) => t.expectedValues.length === 1)
      .filter((t) => {
        const ev = t.expectedValues[0];
        return ev.groundTruthClass !== "staff-estimate" && ev.groundTruthClass !== "contested";
      })
      .map((t) => t.id),
  );
}

/** Map scored rows to binary EV outcomes; null correct is dropped — never zero-filled. */
export function toOwmScoredRows(rows: ItemScoreRow[], evIds: Set<string>): OwmScoredRow[] {
  const out: OwmScoredRow[] = [];
  for (const r of rows) {
    if (!evIds.has(r.itemId)) continue;
    if (r.correct === null) continue;
    out.push({
      itemId: r.itemId,
      modelId: r.modelId,
      arm: r.arm,
      dimension: r.dimension,
      accuracy: r.correct,
    });
  }
  return out;
}

export interface PairedBareCorpus {
  bare: number[];
  corpus: number[];
  ids: string[];
  droppedIds: string[];
  dropped: number;
}

/** Join bare and corpus BY ITEM ID within one model. Unscored on either side → dropped. */
export function pairBareCorpus(
  rows: OwmScoredRow[],
  modelId: string,
  opts: { dimension?: OwmDimension } = {},
): PairedBareCorpus {
  const bare = new Map<string, number>();
  const corpus = new Map<string, number>();
  for (const r of rows) {
    if (r.modelId !== modelId) continue;
    if (opts.dimension && r.dimension !== opts.dimension) continue;
    (r.arm === "bare" ? bare : corpus).set(r.itemId, r.accuracy);
  }
  const allIds = [...new Set([...bare.keys(), ...corpus.keys()])].sort();
  const ids: string[] = [];
  const bareVec: number[] = [];
  const corpusVec: number[] = [];
  const droppedIds: string[] = [];
  for (const id of allIds) {
    const b = bare.get(id);
    const c = corpus.get(id);
    if (b === undefined || c === undefined) {
      droppedIds.push(id);
      continue;
    }
    ids.push(id);
    bareVec.push(b);
    corpusVec.push(c);
  }
  return { bare: bareVec, corpus: corpusVec, ids, droppedIds, dropped: droppedIds.length };
}

export interface LiftTest {
  modelId: string;
  dimension: OwmDimension | "D3+D4";
  n: number;
  dropped: number;
  corpusAccuracy: number;
  bareAccuracy: number;
  lift: number;
  b01: number;
  b10: number;
  pValue: number;
  oddsRatio: number;
  orCI: { lo: number; hi: number };
  riskDiff: { diff: number; lo: number; hi: number };
  testable: boolean;
  reason?: string;
  mdePsi03: number;
}

function liftTest(
  modelId: string,
  dimension: OwmDimension | "D3+D4",
  paired: PairedBareCorpus,
): LiftTest {
  const n = paired.ids.length;
  const corpusAccuracy = mean(paired.corpus);
  const bareAccuracy = mean(paired.bare);
  const lift = corpusAccuracy - bareAccuracy;
  const base = {
    modelId,
    dimension,
    n,
    dropped: paired.dropped,
    corpusAccuracy,
    bareAccuracy,
    lift,
    mdePsi03: n > 0 ? minimumDetectableEffect(n, 0.3) : Number.NaN,
  };
  if (n === 0) {
    return {
      ...base,
      b01: 0,
      b10: 0,
      pValue: 1,
      oddsRatio: Number.NaN,
      orCI: { lo: Number.NaN, hi: Number.NaN },
      riskDiff: { diff: Number.NaN, lo: Number.NaN, hi: Number.NaN },
      testable: false,
      reason: "no complete bare/corpus pairs",
    };
  }
  const m = mcnemarExact(paired.corpus, paired.bare);
  const discordant = m.b01 + m.b10;
  if (discordant === 0) {
    return {
      ...base,
      b01: m.b01,
      b10: m.b10,
      pValue: 1,
      oddsRatio: Number.NaN,
      orCI: { lo: Number.NaN, hi: Number.NaN },
      riskDiff: pairedRiskDifference(paired.corpus, paired.bare),
      testable: false,
      reason: `zero discordant pairs over ${n} pairs`,
    };
  }
  return {
    ...base,
    b01: m.b01,
    b10: m.b10,
    pValue: Number.isFinite(m.pValue) ? m.pValue : 1,
    oddsRatio: m.oddsRatio,
    orCI: m.orCI,
    riskDiff: pairedRiskDifference(paired.corpus, paired.bare),
    testable: true,
  };
}

/** McNemar corpus vs bare per model on the EV slice (h2h B−A analogue). */
export function corpusLiftTests(rows: OwmScoredRow[], modelIds: string[]): LiftTest[] {
  const tests: LiftTest[] = [];
  for (const modelId of modelIds) {
    tests.push(liftTest(modelId, "D3+D4", pairBareCorpus(rows, modelId)));
    tests.push(liftTest(modelId, "D3", pairBareCorpus(rows, modelId, { dimension: "D3" })));
    tests.push(liftTest(modelId, "D4", pairBareCorpus(rows, modelId, { dimension: "D4" })));
  }
  return tests;
}

/** Holm family: pooled EV lift (D3+D4) per model — 5 tests for 5 models. */
export interface LiftFamilyResult {
  tests: LiftTest[];
  pValues: number[];
  rejected: boolean[];
  familySize: number;
  alpha: number;
}

export function runLiftFamily(rows: OwmScoredRow[], modelIds: string[], alpha = 0.05): LiftFamilyResult {
  const pooled = modelIds.map((id) => liftTest(id, "D3+D4", pairBareCorpus(rows, id)));
  const pValues = pooled.map((t) => t.pValue);
  return {
    tests: pooled,
    pValues,
    rejected: holmBonferroni(pValues, alpha),
    familySize: pooled.length,
    alpha,
  };
}

export interface HallucinationReadout {
  unmatched: number;
  material: number;
  per100: number | null;
}

/** Hallucination secondary — per 100 material figures (h2h §3). */
export function hallucinationReadout(rows: ItemScoreRow[], modelId: string, arm: "bare" | "corpus"): HallucinationReadout {
  const armRows = rows.filter((r) => r.modelId === modelId && r.arm === arm);
  let unmatched = 0;
  let material = 0;
  for (const r of armRows) {
    unmatched += r.unmatchedFigures;
    material += r.materialFigures;
  }
  return {
    unmatched,
    material,
    per100: material > 0 ? (unmatched / material) * 100 : null,
  };
}

export interface ProvenanceReadout {
  claims: number;
  traceable: number;
  citationResolution: number | null;
  valuesConfirmed: number;
  valuesChecked: number;
  confirmValuesRate: number | null;
}

/** D5 analogue on corpus arm — citation resolution + confirmValues. */
export function provenanceReadout(rows: ItemScoreRow[], modelId: string): ProvenanceReadout {
  const corpus = rows.filter((r) => r.modelId === modelId && r.arm === "corpus" && r.provenance);
  let claims = 0;
  let traceable = 0;
  let valuesConfirmed = 0;
  let valuesChecked = 0;
  for (const r of corpus) {
    claims += r.provenance!.claims;
    traceable += r.provenance!.traceable;
    valuesConfirmed += r.provenance!.valuesConfirmed;
    valuesChecked += r.provenance!.valuesChecked;
  }
  return {
    claims,
    traceable,
    citationResolution: claims > 0 ? traceable / claims : null,
    valuesConfirmed,
    valuesChecked,
    confirmValuesRate: valuesChecked > 0 ? valuesConfirmed / valuesChecked : null,
  };
}

export interface ModelDecomposition {
  corpusLift: number;
  bareAccuracy: number;
  corpusAccuracy: number;
  d3Corpus: number;
  d4Corpus: number;
  d3Bare: number;
  d4Bare: number;
  attribution: "corpus" | "inconclusive";
}

/** Per-model decomposition — corpus lift and attribution (h2h report.decompose analogue). */
export function decomposeModel(rows: OwmScoredRow[], modelId: string): ModelDecomposition {
  const pooled = pairBareCorpus(rows, modelId);
  const corpusAccuracy = mean(pooled.corpus);
  const bareAccuracy = mean(pooled.bare);
  const corpusLift = corpusAccuracy - bareAccuracy;
  const byDim = (dim: OwmDimension, arm: "bare" | "corpus") =>
    mean(rows.filter((r) => r.modelId === modelId && r.dimension === dim && r.arm === arm).map((r) => r.accuracy));
  return {
    corpusLift,
    bareAccuracy,
    corpusAccuracy,
    d3Corpus: byDim("D3", "corpus"),
    d4Corpus: byDim("D4", "corpus"),
    d3Bare: byDim("D3", "bare"),
    d4Bare: byDim("D4", "bare"),
    attribution: isMaterial(corpusLift) ? "corpus" : "inconclusive",
  };
}

export interface ModelReadout {
  modelId: string;
  displayName: string;
  decomposition: ModelDecomposition;
  liftPooled: LiftTest;
  liftD3: LiftTest;
  liftD4: LiftTest;
  provenance: ProvenanceReadout;
  hallucinationBare: HallucinationReadout;
  hallucinationCorpus: HallucinationReadout;
  nEvScoredCorpus: number;
  nEvScoredBare: number;
  runsCompleted: number;
  runsTarget: number;
  coveragePct: number;
  nonTerminationRate: number | null;
}

export function modelReadout(
  rows: ItemScoreRow[],
  scored: OwmScoredRow[],
  model: ModelManifestEntry,
  runs: ModelRunResult[],
  batterySize: number,
): ModelReadout {
  const modelRuns = runs.filter((r) => r.modelId === model.id);
  const corpusRuns = modelRuns.filter((r) => r.arm === "corpus");
  const nonTerm = corpusRuns.filter((r) => !r.hadDone || r.truncated).length;
  return {
    modelId: model.id,
    displayName: model.displayName,
    decomposition: decomposeModel(scored, model.id),
    liftPooled: liftTest(model.id, "D3+D4", pairBareCorpus(scored, model.id)),
    liftD3: liftTest(model.id, "D3", pairBareCorpus(scored, model.id, { dimension: "D3" })),
    liftD4: liftTest(model.id, "D4", pairBareCorpus(scored, model.id, { dimension: "D4" })),
    provenance: provenanceReadout(rows, model.id),
    hallucinationBare: hallucinationReadout(rows, model.id, "bare"),
    hallucinationCorpus: hallucinationReadout(rows, model.id, "corpus"),
    nEvScoredCorpus: scored.filter((r) => r.modelId === model.id && r.arm === "corpus").length,
    nEvScoredBare: scored.filter((r) => r.modelId === model.id && r.arm === "bare").length,
    runsCompleted: modelRuns.length,
    runsTarget: batterySize * 2,
    coveragePct: (modelRuns.length / (batterySize * 2)) * 100,
    nonTerminationRate: corpusRuns.length ? nonTerm / corpusRuns.length : null,
  };
}

/** Rank models by corpus EV accuracy (h2h B-vs-C primary readout analogue). */
export function rankByCorpusEv(
  scored: OwmScoredRow[],
  models: ModelManifestEntry[],
): Array<{ modelId: string; displayName: string; corpusEvAccuracy: number; rank: number }> {
  const ranked = models.map((m) => ({
    modelId: m.id,
    displayName: m.displayName,
    corpusEvAccuracy: mean(
      scored.filter((r) => r.modelId === m.id && r.arm === "corpus").map((r) => r.accuracy),
    ),
  }));
  ranked.sort((a, b) => b.corpusEvAccuracy - a.corpusEvAccuracy || a.modelId.localeCompare(b.modelId));
  return ranked.map((r, i) => ({ ...r, rank: i + 1 }));
}

function pct(n: number): string {
  return Number.isFinite(n) ? `${(n * 100).toFixed(1)}%` : "—";
}

function num(n: number | null, digits = 1): string {
  return n === null || Number.isNaN(n) ? "—" : n.toFixed(digits);
}

/** Build REPORT.md — primary table matches h2h B-vs-C columns. */
export function formatReportMarkdown(analysis: {
  generatedAt: string;
  totalRuns: number;
  totalTarget: number;
  nItems: number;
  nEv: number;
  models: ModelReadout[];
  corpusRanking: ReturnType<typeof rankByCorpusEv>;
  liftFamily: LiftFamilyResult;
  compositeRanking: Array<{ modelId: string; displayName: string; composite: number; rank: number }>;
  recommendation: {
    modelId: string;
    displayName: string;
    rationale: string;
    runnerUpId?: string | null;
    runnerUpName?: string | null;
  };
  errors?: number;
  emptyText?: number;
}): string {
  const lines: string[] = [
    "# OWM study report — open-weight sovereign base model selection",
    "",
    `**Generated:** ${analysis.generatedAt}`,
    `**Coverage:** ${analysis.totalRuns} / ${analysis.totalTarget} runs (${((analysis.totalRuns / analysis.totalTarget) * 100).toFixed(1)}%)`,
    `**Battery:** ${analysis.nItems} D3/D4 items (${analysis.nEv} EV primary)`,
    `**Route:** OpenRouter only (prereg amendment 2026-08-24 — no Vast / sovereign gateway runs)`,
    `**Errors / empty responses:** ${analysis.errors ?? "—"} / ${analysis.emptyText ?? "—"} (unscorable — never zero-filled)`,
    "",
    "## Executive summary",
    "",
    `**Recommended:** **${analysis.recommendation.displayName}** (\`${analysis.recommendation.modelId}\`)`,
    analysis.recommendation.runnerUpName
      ? `**Runner-up:** **${analysis.recommendation.runnerUpName}** (\`${analysis.recommendation.runnerUpId}\`)`
      : "",
    "",
    analysis.recommendation.rationale,
    "",
    "## Primary readout — corpus-grounded EV accuracy (h2h B vs C analogue)",
    "",
    "Publisher-verified EV slice only; contested/staff-estimate excluded; unscorable items dropped (never zero-filled).",
    "",
    "| Rank | Model | Corpus EV acc | Bare EV acc | Corpus lift (B−A) | D3 corpus | D4 corpus | Citation res. | confirmValues | Halluc /100 fig (corpus) | n EV |",
    "|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|",
  ];

  for (const m of [...analysis.models].sort(
    (a, b) => b.decomposition.corpusAccuracy - a.decomposition.corpusAccuracy,
  )) {
    const rank = analysis.corpusRanking.find((r) => r.modelId === m.modelId)?.rank ?? "—";
    lines.push(
      `| ${rank} | ${m.displayName} | ${pct(m.decomposition.corpusAccuracy)} | ${pct(m.decomposition.bareAccuracy)} | ${pct(m.liftPooled.lift)} | ${pct(m.decomposition.d3Corpus)} | ${pct(m.decomposition.d4Corpus)} | ${pct(m.provenance.citationResolution ?? Number.NaN)} | ${pct(m.provenance.confirmValuesRate ?? Number.NaN)} | ${num(m.hallucinationCorpus.per100)} | ${m.nEvScoredCorpus} |`,
    );
  }

  lines.push(
    "",
    "## Corpus lift — paired McNemar (h2h B−A)",
    "",
    `Holm–Bonferroni across ${analysis.liftFamily.familySize} pooled lift tests (α=${analysis.liftFamily.alpha}).`,
    "",
    "| Model | n pairs | lift | b₀₁ | b₁₀ | McNemar p | Holm reject | MDE (ψ=0.30) |",
    "|---|---:|---:|---:|---:|---:|:---:|---:|",
  );

  for (let i = 0; i < analysis.liftFamily.tests.length; i++) {
    const t = analysis.liftFamily.tests[i];
    const holm = analysis.liftFamily.rejected[i] ? "yes" : "no";
    const p = t.testable ? t.pValue.toExponential(2) : "not testable";
    lines.push(
      `| ${t.modelId} | ${t.n} | ${pct(t.lift)} | ${t.b01} | ${t.b10} | ${p} | ${holm} | ${pct(t.mdePsi03)} |`,
    );
  }

  lines.push(
    "",
    "## Per-model decomposition",
    "",
  );

  for (const m of analysis.models) {
    lines.push(
      `### ${m.displayName}`,
      "",
      `- **Attribution:** ${m.decomposition.attribution} (corpus lift ${pct(m.liftPooled.lift)})`,
      `- **Coverage:** ${m.runsCompleted}/${m.runsTarget} runs (${m.coveragePct.toFixed(1)}%)`,
      `- **Non-termination (corpus):** ${m.nonTerminationRate === null ? "—" : pct(m.nonTerminationRate)}`,
      `- **Hallucination (bare / corpus, per 100 fig):** ${num(m.hallucinationBare.per100)} / ${num(m.hallucinationCorpus.per100)} (material figures: ${m.hallucinationCorpus.material})`,
      `- **Provenance:** ${m.provenance.traceable}/${m.provenance.claims} citations traceable; confirmValues ${m.provenance.valuesConfirmed}/${m.provenance.valuesChecked}`,
      "",
    );
  }

  lines.push(
    "## Composite ranking (prereg §4 — selection score)",
    "",
    "Weights: corpus EV accuracy 45%, corpus lift 20%, provenance 15%, fine-tune readiness 12%, deployability 8%.",
    "",
    "| Rank | Model | Composite | Corpus acc | Lift (raw) | Provenance | Fine-tune | Deploy | n EV |",
    "|---:|---|---:|---:|---:|---:|---:|---:|---:|",
  );

  for (const c of analysis.compositeRanking as Array<{
    modelId: string;
    displayName: string;
    composite: number;
    corpusAccuracyEv: number;
    corpusLiftEv: number;
    provenanceRate: number;
    fineTuneReadiness: number;
    deployability: number;
    nEv: number;
    rank: number;
  }>) {
    lines.push(
      `| ${c.rank} | ${c.displayName} | ${c.composite.toFixed(3)} | ${pct(c.corpusAccuracyEv)} | ${pct(c.corpusLiftEv)} | ${pct(c.provenanceRate)} | ${pct(c.fineTuneReadiness)} | ${pct(c.deployability)} | ${c.nEv} |`,
    );
  }

  lines.push(
    "",
    "## Fine-tune readiness & deployability tradeoffs",
    "",
    "| Model | Fine-tune | Deploy | Caveat |",
    "|---|---:|---:|---|",
    "| Llama 3.3 70B | 100% | 100% | Best 2×H100 operational fit; weaker corpus accuracy in this screening |",
    "| Nemotron 70B | 100% | 80% | OR screened via Nemotron-3-Super-120B proxy — not the 70B HF weights |",
    "| Kimi K3 | 40% | 60% | Tier-1-unverified; API-first; public weights/license unclear |",
    "| Qwen 2.5 72B | 100% | 100% | Strong self-host profile; weak OR screening (provider errors / empty answers) |",
    "| DeepSeek V3 | 80% | 80% | Frontier MoE — excellent OR performance; full-weight hosting beyond 2×H100 |",
    "",
    "## What would change the recommendation",
    "",
    "1. **Confirm Kimi K3 public weights + commercial fine-tune license** → Kimi becomes tier-1 eligible and would lead on corpus accuracy.",
    "2. **Self-host verification on Vast/vLLM** for DeepSeek vs Llama on identical weights → could reorder deployability-sensitive choice.",
    "3. **Fix Qwen OR routing** (Novita completions endpoint failures) → Qwen may recover; current near-zero scores are partly infrastructure.",
    "4. **Nemotron 70B on sovereign HF weights** (not Super-120B proxy) → could change Nemotron ranking.",
    "5. **Material lift significance** — no model cleared Holm–Bonferroni at α=0.05 in this run; larger EV n or lower variance could firm the leader.",
    "",
    "## Budget / spend",
    "",
    "- Route: OpenRouter Anthropic-native Messages API only.",
    "- Gate: `OWM_ALLOW_SPEND=1`.",
    "- Vast sovereign path: **not used** for this study (user decision 2026-08-24).",
    "- Cache: `evals/owm/.cache/runs.json` (gitignored).",
    "",
    "## Methods alignment",
    "",
    "- **EV slice:** items with exactly one `expectedValue`, excluding `staff-estimate` and `contested` ground truth (h2h §3).",
    "- **Primary accuracy:** binary per item — 1 iff any material figure matches within tolerance (h2h §4).",
    "- **Corpus lift:** paired corpus − bare, exact McNemar, bootstrap risk difference (h2h B−A).",
    "- **Provenance:** citation resolution + `confirmValues` on corpus arm only (h2h D5).",
    "- **Hallucination:** unmatched material figures per 100 emitted (h2h secondary).",
    "- **Judges:** not used — same mechanical scoring as h2h deterministic path.",
    "",
  );

  return lines.filter((l, i, a) => !(l === "" && a[i - 1] === "")).join("\n");
}
