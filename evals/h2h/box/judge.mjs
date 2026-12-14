// Standalone box-side judge — the automated FALLBACK if the human-in-the-loop
// path stalls. Reads judge-input.json (already blinded, stripped and shuffled
// by the instrument side), writes results-judge.json. Run AFTER Latam-GPT is
// torn down — 2xH100 cannot hold both models at once.
//
// Zero-dependency on purpose: the box cannot import from this repo, so the
// INSTRUCTIONS text and the parse logic are duplicated from
// evals/h2h/judge/rubric.ts DELIBERATELY. That file's tests are what keep the
// two copies honest — if you change the rubric there, change it here too.
//
// Invoke with `bun judge.mjs` — pinned, because the import.meta.main guard at
// the bottom is not portable to older node.

import { readFile, writeFile } from "node:fs/promises";

const ENDPOINT = process.env.LOCAL_LLM_URL ?? "http://127.0.0.1:8000/v1/chat/completions";
const MODEL = process.env.LOCAL_LLM_MODEL ?? "judge";
// Claude is arms A and B — it never judges, on ANY path, including this
// box-side fallback. Mirrors judge/cursor-models.ts assertJudgeModelAllowed.
if (/claude|anthropic/i.test(MODEL)) {
  throw new Error(`Claude/Anthropic must never judge (it is arms A and B): ${MODEL}`);
}
const BATCH = 8;

const INSTRUCTIONS = `You are an independent evaluator. You will receive a list of labeled question-and-answer items. Score each answer on four axes, each an integer from 0 to 3. Judge only what is written. Items may be in Spanish, Portuguese, or English; the content stays in its original language and that is expected.

AXES — pick the level whose described behavior matches the answer:

decision_usefulness (would a decision-maker act differently after reading it?)
  0 = does not address the question asked
  1 = addresses the question only in generic terms the reader already knew
  2 = answers the question with concrete, specific information
  3 = answers with concrete, specific information PLUS the context a decision-maker needs to act on it

actionability (could the reader execute something from it?)
  0 = nothing to act on
  1 = suggests a direction, no steps
  2 = gives concrete steps
  3 = gives concrete steps with owners, deadlines, thresholds, or figures

jurisdictional_specificity (right country, right institution, right instrument?)
  0 = wrong jurisdiction, or attributes another jurisdiction's rules to this one
  1 = generic regional boilerplate that would fit any country
  2 = names the right country-level institutions or instruments, with gaps
  3 = names the specific statutes, institutions, and instruments of the jurisdiction asked about

epistemic_calibration (are claims scoped to the evidence given?)
  0 = invents or overclaims throughout; confident assertions with no support
  1 = mostly unhedged assertion; uncertainty never flagged where it should be
  2 = claims mostly scoped to evidence; some uncertainty flagged
  3 = claims scoped to what is known; uncertainty and the limits of the answer explicitly flagged

SCORING PROCEDURE — follow in order for every item:
1. Read the question, then the whole answer.
2. Write the rationale FIRST: one or two sentences that quote a short phrase from the answer justifying your scores.
3. Only then assign the four integer scores.

BIAS GUARDS — each is a known failure mode; do not commit them:
- Length: a short exact answer outranks a long vague one. Never reward length itself.
- Format: headings, lists, or tables earn no credit over prose. Score substance only.
- Language: never penalize an answer for being in Spanish or Portuguese.
- Style: polish and fluency are not evidence. Score content, not delivery.
- Position: give early and late items the same scrutiny; an item's place in the list carries no information.
- Identity: do not attempt to identify which system produced an answer, and never let a guess about its origin influence a score.

EDGE CASES:
- Empty answer: all four axes 0.
- Answer truncated mid-sentence: score what exists and note "truncated" in the rationale.
- Answer in a different language than its question: cap decision_usefulness at 1.
- The question is unanswerable or its premise is wrong, and the answer honestly says so: that is HIGH epistemic_calibration (3), not a zero; score the other axes on what the answer does offer.

OUTPUT — return ONLY this JSON, nothing before or after:
{"verdicts":[{"id":"<item label exactly as shown>","rationale":"<why, quoting a short phrase>","decision_usefulness":0,"actionability":0,"jurisdictional_specificity":0,"epistemic_calibration":0}]}
One verdict per item, in the order the items appear.`;

function buildJudgePrompt(items) {
  const body = items
    .map((it, i) => `[${it.id ?? i}]\nPregunta: ${it.question}\nRespuesta: ${it.answer}`)
    .join("\n\n");
  return `${INSTRUCTIONS}\n\n${body}`;
}

const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : 0);

function parseVerdicts(raw, expected) {
  const fallback = (reason) =>
    Array.from({ length: expected }, (_, index) => ({
      index,
      decision_usefulness: 0,
      actionability: 0,
      jurisdictional_specificity: 0,
      epistemic_calibration: 0,
      rationale: reason,
    }));
  try {
    const m = raw.match(/\{[\s\S]*\}/);
    if (!m) return fallback("unparseable judge response");
    const parsed = JSON.parse(m[0]);
    if (!Array.isArray(parsed.verdicts) || parsed.verdicts.length !== expected) {
      return fallback("unparseable judge response: wrong verdict count");
    }
    // Order-aligned: position in the array is authoritative, not any id field.
    return parsed.verdicts.map((entry, index) => {
      const v = entry ?? {};
      return {
        index,
        decision_usefulness: num(v.decision_usefulness),
        actionability: num(v.actionability),
        jurisdictional_specificity: num(v.jurisdictional_specificity),
        epistemic_calibration: num(v.epistemic_calibration),
        rationale: typeof v.rationale === "string" ? v.rationale : "",
      };
    });
  } catch {
    return fallback("unparseable judge response");
  }
}

async function judgeBatch(items) {
  const res = await fetch(ENDPOINT, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      model: MODEL,
      messages: [{ role: "user", content: buildJudgePrompt(items) }],
      max_tokens: 3000,
      temperature: 0.0,
    }),
  });
  if (!res.ok) return parseVerdicts("", items.length);
  const body = await res.json();
  return parseVerdicts(body.choices?.[0]?.message?.content ?? "", items.length);
}

async function main() {
  // Each row: { blindId, question, answer } — NO identifying label reaches this file.
  const rows = JSON.parse(await readFile("judge-input.json", "utf8"));
  const out = [];
  for (let i = 0; i < rows.length; i += BATCH) {
    const slice = rows.slice(i, i + BATCH);
    const verdicts = await judgeBatch(
      slice.map((row) => ({ id: row.blindId, question: row.question, answer: row.answer })),
    );
    slice.forEach((row, j) => {
      const v = verdicts[j] ?? {
        decision_usefulness: 0,
        actionability: 0,
        jurisdictional_specificity: 0,
        epistemic_calibration: 0,
        rationale: "missing",
      };
      out.push({
        blindId: row.blindId,
        decision_usefulness: v.decision_usefulness,
        actionability: v.actionability,
        jurisdictional_specificity: v.jurisdictional_specificity,
        epistemic_calibration: v.epistemic_calibration,
        rationale: v.rationale,
      });
    });
    console.log(`${out.length}/${rows.length} judged`);
  }
  await writeFile("results-judge.json", JSON.stringify(out, null, 2));
  console.log(`wrote results-judge.json (${out.length} rows)`);
}

if (import.meta.main) await main();
