#!/usr/bin/env bun
/**
 * chat-faithfulness.ts — CLAIM-LEVEL faithfulness eval for the data assistant.
 *
 * scripts/chat-eval.ts proves citations RESOLVE (no invented ids). This proves
 * they're FAITHFUL: every cited claim is actually supported by the evidence the
 * assistant retrieved. It drives the real agent loop (runChat), captures the
 * EXACT tool outputs the model saw (via the eval-only `onTool` hook), decomposes
 * each answer into cited claims, and grades each one with a few-shot LLM judge
 * (server/chat/faithfulness.ts → judgeClaims). This is the metric the frontier
 * grounded systems optimize (attribution precision; RAGAS faithfulness).
 *
 *   OPENROUTER_API_KEY=sk-or-... bun run scripts/chat-faithfulness.ts
 *   CHAT_JUDGE_MODEL=anthropic/claude-sonnet-4.6 OPENROUTER_API_KEY=... bun run scripts/chat-faithfulness.ts
 *
 * Without a key it prints setup help and exits 0 (no false CI failure). With a
 * key it prints a per-case + aggregate report and exits non-zero when aggregate
 * attribution precision falls below CHAT_FAITH_MIN (default 0.85) or more than
 * one cited claim across the suite is judged unsupported — so a real
 * mis-attribution regression blocks a ship. Claims the judge could not grade
 * ("judge_error") are reported separately, never counted as unsupported or in
 * the precision; the run fails when more than 5% of claims are judge errors.
 */

import { FsDataSource } from "../server/chat/data-fs.js";
import { parseChatRequest, runChat } from "../server/chat/handler.js";
import { answerModel, chatApiKey } from "../server/chat/provider.js";
import {
  extractClaims,
  extractClaimsRaw,
  judgeClaims,
  refineCitedClaims,
  scoreFaithfulness,
} from "../server/chat/faithfulness.js";
import type { ChatCitation, ChatLang, ChatPageContext } from "../server/chat/types.js";

const data = new FsDataSource(`${import.meta.dir}/../public/data`);
const MIN_PRECISION = Number(process.env.CHAT_FAITH_MIN ?? "0.85");
const JUDGE_MODEL = process.env.CHAT_JUDGE_MODEL || undefined;
const MAX_JUDGE_ERROR_RATE = 0.05;

interface Case {
  name: string;
  q: string;
  lang?: ChatLang;
  context?: ChatPageContext;
}

// Figure-producing, grounded cases — the ones where mis-attribution would do
// real damage. (Off-topic/decline cases produce no cited claims, so they're
// covered by chat-eval, not here.)
const CASES: Case[] = [
  { name: "country status (educación · PRY)", q: "¿Cómo está Paraguay en educación? Dame las cifras principales con sus fuentes.", context: { country: "PRY", parameter: "educacion" } },
  { name: "country comparison (salud)", q: "Compara Brasil, México y Chile en salud con cifras.", lang: "es" },
  { name: "regional leader (educación)", q: "¿Qué país lidera la región en educación y con qué cifra?" },
  { name: "english · southern cone education", q: "How does Paraguay compare with the Southern Cone on education? Give the figures.", lang: "en" },
  { name: "AI regulation status", q: "¿Qué países de la región ya tienen una ley de IA? Nómbralos con su fuente." },
  { name: "compute leader (frontier stack)", q: "¿Qué país lidera la región en capacidad de cómputo y por qué? Cifras y fuentes." },
  { name: "security trend (homicidios)", q: "¿Cómo ha evolucionado la tasa de homicidios en México? Da las cifras clave." },
];

interface Captured {
  text: string;
  citeIds: Set<string>;
  evidence: string[]; // one entry per tool call: "=== name ===\n<json>"
  hadDone: boolean;
  hadError: boolean;
}

async function runCase(c: Case, apiKey: string): Promise<Captured> {
  const cap: Captured = { text: "", citeIds: new Set(), evidence: [], hadDone: false, hadError: false };
  const req = parseChatRequest({ messages: [{ role: "user", content: c.q }], lang: c.lang ?? "es", context: c.context });
  const stream = await runChat(req, {
    data,
    apiKey,
    followups: false,
    onTool: ({ name, result, citations }) => {
      cap.evidence.push(`=== ${name} ===\n${JSON.stringify(result)}`);
      for (const cit of citations as ChatCitation[]) if (cit?.id) cap.citeIds.add(cit.id);
    },
  });
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let i: number;
    while ((i = buf.indexOf("\n\n")) !== -1) {
      const block = buf.slice(0, i);
      buf = buf.slice(i + 2);
      let event = "message";
      const dl: string[] = [];
      for (const line of block.split("\n")) {
        if (line.startsWith("event:")) event = line.slice(6).trim();
        else if (line.startsWith("data:")) dl.push(line.slice(5).trim());
      }
      if (!dl.length) continue;
      const payload = JSON.parse(dl.join("\n"));
      if (event === "text") cap.text += payload.d;
      else if (event === "citations") for (const ci of payload.items) cap.citeIds.add(ci.id);
      else if (event === "error") cap.hadError = true;
      else if (event === "done") cap.hadDone = true;
    }
  }
  return cap;
}

async function main() {
  const apiKey = chatApiKey();
  if (!apiKey) {
    console.log("⚠  No chat key set (OPENROUTER_API_KEY or ANTHROPIC_API_KEY) — skipping faithfulness eval.");
    console.log("   Run:  OPENROUTER_API_KEY=sk-or-... bun run scripts/chat-faithfulness.ts");
    process.exit(0);
  }
  console.log(`\nClaim-level faithfulness eval — answer=${answerModel()}, judge=${JUDGE_MODEL ?? "followup model (Haiku)"}, ${CASES.length} cases`);
  console.log(`Pass bar: aggregate attribution precision ≥ ${MIN_PRECISION}, ≤1 unsupported claim across the suite.\n`);

  let totCited = 0, totSupported = 0, totPartial = 0, totUnsupported = 0, totJudgeErrors = 0, totUncited = 0;
  const perCase: Array<{ name: string; precision: number; cited: number; unsupported: number; judgeErrors: number; uncited: number }> = [];
  const droppedSamples: string[] = [];
  const unsupportedSamples: Array<{ claim: string; ids: string[]; rationale: string; caseName: string }> = [];

  for (const c of CASES) {
    let cap: Captured;
    try {
      cap = await runCase(c, apiKey);
    } catch (e) {
      console.log(`  ✗ ${c.name} — run threw: ${(e as Error).message}`);
      perCase.push({ name: c.name, precision: 0, cited: 0, unsupported: 0, judgeErrors: 0, uncited: 0 });
      totUnsupported += 1; // count a crashed case as a failure signal
      continue;
    }
    const raw = extractClaimsRaw(cap.text);
    const { kept, dropped } = refineCitedClaims(raw.cited);
    // Prefer noise-shaped drops (empty / no-letter / parenthetical) in the
    // sample so the PR body shows harness artifacts, not only deduped prose.
    const ranked = [...dropped].sort((a, b) => {
      const score = (t: string) => {
        if (!t.trim()) return 0;
        if (/^\([^)]*\)\.?$/.test(t.trim())) return 1;
        if (!/\p{L}/u.test(t.replace(/[*_`~]/g, ""))) return 2;
        return 3; // duplicate of a kept claim
      };
      return score(a.text) - score(b.text);
    });
    for (const d of ranked) {
      if (droppedSamples.length >= 30) break;
      const line = JSON.stringify({ text: d.text, ids: d.ids });
      if (droppedSamples.includes(line)) continue;
      droppedSamples.push(line);
    }
    const ex = extractClaims(cap.text);
    // kept must match extractClaims — refine once above only for sampling.
    if (ex.cited.length !== kept.length) {
      console.log(`  ? ${c.name} — refine/extractClaims length mismatch (${kept.length} vs ${ex.cited.length})`);
    }
    const evidence = cap.evidence.join("\n\n");
    const verdicts = await judgeClaims({
      apiKey,
      claims: ex.cited,
      evidence,
      evidenceEntries: cap.evidence,
      lang: c.lang ?? "es",
      model: JUDGE_MODEL,
    });
    const s = scoreFaithfulness(ex, verdicts);

    totCited += s.cited_claims; totSupported += s.supported; totPartial += s.partial;
    totUnsupported += s.unsupported; totJudgeErrors += s.judge_errors; totUncited += s.uncited_figures;
    perCase.push({ name: c.name, precision: s.precision, cited: s.cited_claims, unsupported: s.unsupported, judgeErrors: s.judge_errors, uncited: s.uncited_figures });

    const flag = s.unsupported > 0 ? "✗" : s.precision >= MIN_PRECISION ? "✓" : "▲";
    console.log(`  ${flag} ${c.name}`);
    console.log(`      precision ${s.precision} · ${s.cited_claims} cited (${s.supported} ok / ${s.partial} partial / ${s.unsupported} unsupported / ${s.judge_errors} judge errors) · ${s.uncited_figures} uncited figures`);
    for (const v of verdicts.filter((v) => v.verdict !== "supported")) {
      console.log(`      ${v.verdict === "unsupported" ? "✗" : v.verdict === "judge_error" ? "?" : "▲"} "${v.claim.slice(0, 90)}" [${v.ids.join(",")}]`);
      console.log(`          ↳ ${v.rationale.slice(0, 140)}`);
      if (v.verdict === "unsupported" && unsupportedSamples.length < 5) {
        unsupportedSamples.push({ claim: v.claim, ids: v.ids, rationale: v.rationale, caseName: c.name });
      }
    }
  }

  const judged = totCited - totJudgeErrors;
  const aggPrecision = Math.round(((totSupported + 0.5 * totPartial) / (judged || 1)) * 1000) / 1000;
  const judgeErrorRate = totCited ? totJudgeErrors / totCited : 0;
  console.log(`\n── Aggregate ──`);
  console.log(`  attribution precision: ${aggPrecision}  (${totSupported} supported / ${totPartial} partial / ${totUnsupported} unsupported of ${judged} judged claims)`);
  console.log(`  judge errors: ${totJudgeErrors} of ${totCited} cited claims (${(judgeErrorRate * 100).toFixed(1)}%, bar ≤${MAX_JUDGE_ERROR_RATE * 100}%) — not scored`);
  console.log(`  uncited material figures across suite: ${totUncited}`);
  console.table(perCase);

  console.log(`\n── Dropped claim units (sample ≤30) ──`);
  if (!droppedSamples.length) console.log("  (none)");
  else droppedSamples.forEach((s, i) => console.log(`  ${i + 1}. ${s}`));

  console.log(`\n── Remaining unsupported (sample ≤5) ──`);
  if (!unsupportedSamples.length) console.log("  (none)");
  else {
    for (const u of unsupportedSamples) {
      console.log(`  [${u.caseName}] "${u.claim.slice(0, 120)}" ids=${u.ids.join(",")}`);
      console.log(`      ↳ ${u.rationale}`);
    }
  }

  const judgeOk = judgeErrorRate <= MAX_JUDGE_ERROR_RATE;
  const pass = judgeOk && aggPrecision >= MIN_PRECISION && totUnsupported <= 1;
  console.log(`\n${pass ? "PASS" : "FAIL"} — precision ${aggPrecision} (bar ${MIN_PRECISION}), ${totUnsupported} unsupported (bar ≤1), judge errors ${(judgeErrorRate * 100).toFixed(1)}% (bar ≤${MAX_JUDGE_ERROR_RATE * 100}%)${judgeOk ? "" : " — judge could not grade enough claims; the precision above is not a faithfulness result"}\n`);
  process.exit(pass ? 0 : 1);
}

main();
