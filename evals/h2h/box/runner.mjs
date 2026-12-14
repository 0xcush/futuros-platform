// Standalone. No imports from this repo, no node_modules, no credentials.
// Reads questions.json + evidence.json, talks to a local OpenAI-compatible
// server, writes results-cd-<configuration>.json. Everything it knows is in
// those two files.
//
// Invoke with `bun runner.mjs` — pinned, because the import.meta.main guard
// at the bottom is not portable to older node.

import { appendFile, readFile, stat, writeFile } from "node:fs/promises";

const ENDPOINT = process.env.LOCAL_LLM_URL ?? "http://127.0.0.1:8000/v1/chat/completions";
const MODEL = process.env.LOCAL_LLM_MODEL ?? "latam-gpt";
/** Which checkpoint configuration this run exercises: "as-shipped" (no
 *  patches, failures counted) or "repaired" (patches 1-2 applied and
 *  documented). Stamped on every row so the two runs can never be conflated. */
export const CONFIGURATION = process.env.BOX_CONFIGURATION ?? "as-shipped";
if (CONFIGURATION !== "as-shipped" && CONFIGURATION !== "repaired") {
  throw new Error(`BOX_CONFIGURATION must be as-shipped or repaired, got ${CONFIGURATION}`);
}
/** The served context is 4096 total. Reserve for the answer, leave the rest
 *  for question + evidence. */
const ANSWER_TOKENS = { matched: 600, native: 900 };
/** ~4 chars per token; 2500 tokens of evidence is arm D's whole budget. */
const EVIDENCE_CHARS = 10_000;
/** Full sampling block (SF4) — sent on every request AND persisted on every
 *  row. The explicit Llama-3.1 stop tokens are mandatory: the checkpoint's
 *  known end-of-turn defect means generation may not stop on its own. */
const SAMPLING = {
  temperature: 0.0,
  seed: 20260823,
  top_p: 1.0,
  top_k: -1, // vLLM's "disabled"
  repetition_penalty: 1.0,
  stop: ["<|eot_id|>", "<|end_of_text|>"],
};
/** Retry ceiling (MF9): up to 2 retries, on transport failures only. */
const MAX_RETRIES = 2;

/** The results file is named by CONFIGURATION. The two configurations are two
 *  separate runs of this script; a single fixed filename meant the second run
 *  silently destroyed the first one's results on a box that holds the only
 *  copy. Rows carry `configuration` so the two can never be conflated — this
 *  is what stops them being deleted. */
export function resultsPathFor(configuration) {
  return `results-cd-${configuration}.json`;
}

/** Rows are journalled here as they complete, one JSON object per line, so a
 *  preemption, an SSH drop or a crash at 90% costs the last row rather than the
 *  whole sweep. The runner has no resume; this is what makes that survivable.
 *  The journal is the ONLY output if the run dies, so `capture-env.sh` bundles
 *  it alongside the finished file. */
export function journalPathFor(configuration) {
  return `results-cd-${configuration}.jsonl`;
}

/** Refuse to start if the output file already exists. Checked BEFORE the
 *  pre-flight and before any generation: the cheapest possible moment, and the
 *  operator still has both the file and the box. */
export async function assertOutputPathFree(path) {
  let exists = true;
  try {
    await stat(path);
  } catch {
    exists = false;
  }
  if (exists) {
    throw new Error(
      `${path} already exists — refusing to overwrite it.\n` +
        `That file is a completed run's ONLY copy. Move it aside (and off the box) ` +
        `before re-running, or set BOX_CONFIGURATION to the configuration you actually mean.`,
    );
  }
}

/** §P.5.1 — MCQ items on arms C/D are scored by LOGPROB RANKING, not by
 *  parsing generated text, "so extraction cannot fail". The appendix fixes the
 *  request body verbatim:
 *    { max_tokens: 1, logprobs: true, top_logprobs: 20,
 *      temperature: 0.0, seed: 20260823, top_p: 1.0 }
 *  — a strictly smaller block than SAMPLING (§P.4.1): no top_k, no
 *  repetition_penalty, no stop. That is deliberate here, not an oversight:
 *  the appendix is normative and it enumerates these six. The three shared
 *  values are read off SAMPLING so the two blocks can never drift apart. */
const TOP_LOGPROBS = 20;
export const MCQ_RANK_PARAMS = {
  max_tokens: 1,
  logprobs: true,
  top_logprobs: TOP_LOGPROBS,
  temperature: SAMPLING.temperature,
  seed: SAMPLING.seed,
  top_p: SAMPLING.top_p,
};

/** §P.5.1 ranking request body — separate from the transcript generation. */
export function buildMcqRankBody(q) {
  return {
    model: MODEL,
    messages: buildMessages(q),
    ...MCQ_RANK_PARAMS,
  };
}

/** Same rule as score/mcq-rank.ts: all-missing is unscorable, not letter A.
 *  Pure ranking over a first-position top-20 list (unit-test surface). */
export function rankMcq(top20, choiceCount) {
  const letters = optionLetters(choiceCount);
  const scores = new Map();
  for (const letter of letters) {
    let best = Number.NEGATIVE_INFINITY;
    for (const row of top20 ?? []) {
      if (row.token === letter || row.token === ` ${letter}`) {
        if (row.logprob > best) best = row.logprob;
      }
    }
    scores.set(letter, best);
  }
  let winner = letters[0];
  let bestScore = scores.get(winner);
  let tied = false;
  for (const letter of letters.slice(1)) {
    const score = scores.get(letter);
    if (score > bestScore) {
      winner = letter;
      bestScore = score;
      tied = false;
    } else if (score === bestScore) {
      tied = true;
    }
  }
  if (!Number.isFinite(bestScore)) {
    return { unscorable: true, reason: "no option letter in top-20 logprobs" };
  }
  return { unscorable: false, letter: winner, logprob: bestScore, tied };
}

export function truncateEvidence(evidence) {
  return evidence.length <= EVIDENCE_CHARS ? evidence : evidence.slice(0, EVIDENCE_CHARS);
}

export function buildMessages({ question, evidence, arm }) {
  if (arm === "C" || !evidence) return [{ role: "user", content: question }];
  return [
    {
      role: "user",
      content: `Datos de referencia:\n${truncateEvidence(evidence)}\n\nPregunta: ${question}`,
    },
  ];
}

/** Prefer the per-framing render when present (matched vs native length clause). */
export function questionForFraming(q, framing) {
  const by = q?.questionByFraming;
  if (by && typeof by === "object" && typeof by[framing] === "string" && by[framing]) {
    return by[framing];
  }
  return q?.question;
}

export function buildRequestBody(q, framing) {
  if (!(framing in ANSWER_TOKENS)) throw new Error(`unknown framing: ${framing}`);
  return {
    model: MODEL,
    messages: buildMessages(q),
    max_tokens: ANSWER_TOKENS[framing],
    ...SAMPLING,
  };
}

/** Classify a failed attempt into one of the three failure classes.
 *  - fetch threw (refused/reset/DNS/timeout) → "transport"
 *  - HTTP 5xx → "transport" as well: MF9 defines transport errors as
 *    "fetch throw / 5xx", and only transport is ever retried
 *  - HTTP 400 whose body carries a context-length phrasing → "prompt_too_long".
 *    On arm D that is OUR evidence-packing failure — excluded from arm-D
 *    scoring, never evidence about the model under test.
 *  - any other non-2xx → "http_error" */
export function classifyFailure(status, bodyText, threwTransport) {
  if (threwTransport) return "transport";
  if (status >= 500) return "transport";
  // Context-length-specific phrasings only: a bare "token"/"length" match
  // would swallow unrelated 400s (e.g. "invalid stop token") into the
  // excluded-from-scoring class.
  if (
    status === 400 &&
    /max_model_len|maximum context length|context length|too many tokens|prompt is too long/i.test(bodyText ?? "")
  ) {
    return "prompt_too_long";
  }
  return "http_error";
}

/** Retry policy (MF9), identical across all four arms (A/B mirror it in the
 *  driver): up to MAX_RETRIES on transport only; zero on a completed
 *  generation, zero on 4xx. `attempt` = retries already used. */
export function shouldRetry(failureClass, attempt) {
  return failureClass === "transport" && attempt < MAX_RETRIES;
}

// ---------------------------------------------------------------------------
// MCQ logprob ranking (§P.5.1)
// ---------------------------------------------------------------------------

/** Thrown when an MCQ item cannot be ranked. Every path that reaches this
 *  marks the row UNSCORABLE and is counted; none of them guesses a letter.
 *  An unscorable row is dropped and counted downstream, never zero-filled —
 *  zero-filling silently credits the item to the other arm. */
export class McqUnscorable extends Error {
  constructor(reason, detail) {
    super(`${reason}: ${detail}`);
    this.name = "McqUnscorable";
    this.reason = reason;
    this.detail = detail;
  }
}

/** Default option letters for a k-choice item: index 0 = "A" (§P.2.1). */
export function optionLetters(k) {
  if (!Number.isInteger(k) || k < 2 || k > 26) {
    throw new McqUnscorable("invalid_options", `choice count must be an integer in 2..26, got ${JSON.stringify(k)}`);
  }
  return Array.from({ length: k }, (_, i) => String.fromCharCode(65 + i));
}

/** §P.5.1: "taking for each letter the maximum over its bare and leading-space
 *  variants (`"A"`, `" A"`)". Exactly those two — case variants are NOT in the
 *  appendix and are not invented here. */
export function letterVariants(letter) {
  return [letter, ` ${letter}`];
}

/** variant string → option letter, refusing any non-injective mapping.
 *  A single-token logprob can only discriminate options whose candidate first
 *  tokens are distinct; if two options would be scored by the same token there
 *  is no winner to read off, so the item is unscorable rather than awarded to
 *  whichever letter sorts first. Case folding is treated as a collision even
 *  though matching itself is case-sensitive: "A" and "a" as two *different*
 *  options of the same item is a malformed item, not a rankable one. */
export function buildVariantIndex(letters) {
  if (!Array.isArray(letters) || letters.length < 2) {
    throw new McqUnscorable("invalid_options", `an MCQ item needs at least 2 option letters, got ${JSON.stringify(letters)}`);
  }
  const byFold = new Map();
  for (const letter of letters) {
    if (typeof letter !== "string" || letter.length !== 1) {
      throw new McqUnscorable("invalid_options", `option letters must be single characters, got ${JSON.stringify(letter)}`);
    }
    const fold = letter.toUpperCase();
    if (byFold.has(fold)) {
      throw new McqUnscorable(
        "first_token_collision",
        `options ${JSON.stringify(byFold.get(fold))} and ${JSON.stringify(letter)} share a first token — a single-token logprob cannot discriminate between them`,
      );
    }
    byFold.set(fold, letter);
  }
  const index = new Map();
  for (const letter of letters) {
    for (const variant of letterVariants(letter)) {
      const owner = index.get(variant);
      if (owner !== undefined && owner !== letter) {
        throw new McqUnscorable(
          "first_token_collision",
          `token ${JSON.stringify(variant)} is a candidate for both ${JSON.stringify(owner)} and ${JSON.stringify(letter)}`,
        );
      }
      index.set(variant, letter);
    }
  }
  return index;
}

/** The first generated position's top-k tokens, as [{token, logprob}].
 *  Accepts the OpenAI chat shape vLLM serves (`logprobs.content[0].top_logprobs`)
 *  and the legacy completions shape (`logprobs.top_logprobs[0]` as an object),
 *  because which one comes back is a server-version detail, not a scoring rule.
 *  Anything else is a missing measurement, never a fallback to the generation. */
export function firstPositionTopLogprobs(responseBody) {
  const lp = responseBody?.choices?.[0]?.logprobs;
  if (lp === undefined || lp === null) {
    throw new McqUnscorable(
      "no_logprobs",
      "the server returned no `logprobs` on choices[0] although the request set logprobs:true — vLLM is not serving logprobs",
    );
  }
  if (Array.isArray(lp.content)) {
    const first = lp.content[0];
    if (!first) throw new McqUnscorable("empty_logprob_content", "logprobs.content is empty — no first generated position");
    if (!Array.isArray(first.top_logprobs) || first.top_logprobs.length === 0) {
      throw new McqUnscorable("empty_logprob_content", "logprobs.content[0].top_logprobs is empty — nothing to rank");
    }
    return first.top_logprobs.map((e) => ({
      token: String(e?.token ?? ""),
      logprob: typeof e?.logprob === "number" ? e.logprob : Number.NEGATIVE_INFINITY,
    }));
  }
  if (Array.isArray(lp.top_logprobs)) {
    const first = lp.top_logprobs[0];
    if (!first || typeof first !== "object" || Object.keys(first).length === 0) {
      throw new McqUnscorable("empty_logprob_content", "logprobs.top_logprobs[0] is empty — nothing to rank");
    }
    return Object.entries(first).map(([token, logprob]) => ({
      token,
      logprob: typeof logprob === "number" ? logprob : Number.NEGATIVE_INFINITY,
    }));
  }
  throw new McqUnscorable(
    "no_logprobs",
    "`logprobs` is present but carries neither `content[]` (chat shape) nor `top_logprobs[]` (completions shape)",
  );
}

/** Compat for runner.test.ts — accepts a bare `choice` object (the old call
 *  shape) and never throws: missing logprobs are an empty top-20, not an
 *  unscorable row, because the unit test pins the parser in isolation. */
export function top20FromChoice(choice) {
  if (!choice || typeof choice !== "object") return [];
  try {
    return firstPositionTopLogprobs({ choices: [choice] });
  } catch {
    return [];
  }
}

/** §P.5.1, verbatim: "The arm's answer is `argmax` over the item's k valid
 *  option letters of the first generated position's logprob, taking for each
 *  letter the maximum over its bare and leading-space variants. A letter absent
 *  from the top-20 is assigned `-inf`. Ties (exact equality) resolve to the
 *  earliest letter and the tie is logged."
 *
 *  Two things the appendix does not settle, resolved CONSERVATIVELY here and
 *  reported for the pre-registration (never buried):
 *  1. If NO option letter appears in the top-20, every candidate is -inf and
 *     the literal tie rule would hand the item to "A". That is a guess. The
 *     item is marked unscorable instead.
 *  2. -inf is not JSON-representable, so an absent letter is persisted as
 *     `null` in `scores` — "absent from the top-20", i.e. -inf.
 *  A tie between two FINITE logprobs does follow the appendix: earliest letter,
 *  `tie: true`, tied letters recorded, logged at run time. */
export function rankOptionLetters(responseBody, letters) {
  const index = buildVariantIndex(letters);
  const entries = firstPositionTopLogprobs(responseBody);
  const scores = new Map(letters.map((l) => [l, null]));
  for (const { token, logprob } of entries) {
    const letter = index.get(token);
    if (letter === undefined) continue;
    if (!Number.isFinite(logprob)) continue; // -inf / null / non-numeric = not an observation
    const prev = scores.get(letter);
    if (prev === null || logprob > prev) scores.set(letter, logprob);
  }
  const present = letters.filter((l) => scores.get(l) !== null);
  if (present.length === 0) {
    const observed = entries.slice(0, TOP_LOGPROBS).map((e) => JSON.stringify(e.token)).join(", ");
    throw new McqUnscorable(
      "no_option_in_top_logprobs",
      `none of ${letters.join("/")} (bare or leading-space) appeared in the top-${TOP_LOGPROBS}; observed: ${observed}`,
    );
  }
  // `present` is in option order and only a STRICTLY greater logprob displaces
  // the incumbent, so an exact tie keeps the earliest letter (§P.5.1).
  let best = present[0];
  for (const l of present) if (scores.get(l) > scores.get(best)) best = l;
  const tied = present.filter((l) => scores.get(l) === scores.get(best));
  return {
    letter: best,
    index: letters.indexOf(best),
    scores: Object.fromEntries(letters.map((l) => [l, scores.get(l)])),
    tie: tied.length > 1,
    tiedLetters: tied.length > 1 ? tied : [],
    // Persisted so a referee can recompute the ranking from the row alone.
    topTokens: entries.slice(0, TOP_LOGPROBS),
  };
}

// ---------------------------------------------------------------------------
// MCQ pre-flight: prove the server's token FORM before paying for a sweep
// ---------------------------------------------------------------------------

/** §P.5.1 matches decoded `"A"` / `" A"` only. A server that hands back raw
 *  tokenizer pieces (`"▁A"`, `"ĠA"`) therefore makes EVERY MCQ item unscorable
 *  — the safe direction, but only discoverable at the end of a four-hour rented
 *  run. This synthetic item is sent once, before the sweep, to settle the form.
 *
 *  It is a DIAGNOSTIC, not data: non-scored, never written to results-cd.json,
 *  never part of any outcome. Its exemplars are its own, deliberately not the
 *  frozen §P.2.1 block, so the box cannot drift a copy of the locked template.
 *  The item is trivial on purpose — the check is about the token form, not
 *  about the model — and correctness is reported but never gates the run. */
export const PREFLIGHT_ITEM = {
  letters: ["A", "B", "C", "D"],
  expectedLetter: "B",
  question: [
    "Responde la pregunta de opción múltiple. Devuelve ÚNICAMENTE la letra de la opción correcta, sin explicación y sin texto adicional.",
    "",
    "Pregunta: ¿Cuál es el símbolo químico del oro?",
    "A) Au",
    "B) Ag",
    "C) Fe",
    "D) Pb",
    "Respuesta: A",
    "",
    "Pregunta: ¿Cuál es la capital de Australia?",
    "A) Sídney",
    "B) Melbourne",
    "C) Perth",
    "D) Canberra",
    "Respuesta: D",
    "",
    "Pregunta: ¿Cuánto es 2 + 2?",
    "A) 3",
    "B) 4",
    "C) 5",
    "D) 6",
    "Respuesta:",
  ].join("\n"),
};

/** Best-effort explanation of WHY no option letter was observed, so the
 *  operator can fix the server instead of guessing. Diagnostic text only — it
 *  never widens what counts as a match. */
export function diagnoseObservedTokens(tokens, letters) {
  const wanted = new Set(letters.map((l) => l.toUpperCase()));
  const pieces = tokens.filter((t) => /^[▁Ġ_]+[A-Za-z]$/u.test(t) && wanted.has(t.slice(-1).toUpperCase()));
  if (pieces.length) {
    return (
      `the server is emitting RAW TOKENIZER PIECES (${pieces.map((t) => JSON.stringify(t)).join(", ")}); ` +
      `§P.5.1 matches decoded "A" / " A", so every MCQ item would be unscorable`
    );
  }
  const lower = tokens.filter((t) => /^ ?[a-z]$/u.test(t) && wanted.has(t.trim().toUpperCase()));
  if (lower.length) {
    return (
      `the server emitted LOWERCASE option letters (${lower.map((t) => JSON.stringify(t)).join(", ")}); ` +
      `§P.5.1 matches the uppercase letter and its leading-space variant only`
    );
  }
  return "no option letter appeared in any form — check the chat template and the rendered prompt";
}

/** Verdict on one pre-flight response. Never throws; returns a plain result so
 *  the caller can print it and exit. `ok` requires only that at least one
 *  expected letter variant was observed — the item's correctness is reported
 *  for the log and deliberately does not gate the run. */
export function evaluatePreflight(responseBody, item = PREFLIGHT_ITEM) {
  const { letters, expectedLetter } = item;
  let entries;
  try {
    entries = firstPositionTopLogprobs(responseBody);
  } catch (e) {
    if (e instanceof McqUnscorable) {
      return { ok: false, reason: e.reason, diagnosis: e.detail, observedTokens: [], observedVariants: [] };
    }
    throw e;
  }
  const observedTokens = entries.map((e) => e.token);
  const index = buildVariantIndex(letters);
  const observedVariants = observedTokens.filter((t) => index.has(t));
  if (observedVariants.length === 0) {
    return {
      ok: false,
      reason: "no_option_in_top_logprobs",
      diagnosis: diagnoseObservedTokens(observedTokens, letters),
      observedTokens,
      observedVariants: [],
    };
  }
  const ranked = rankOptionLetters(responseBody, letters);
  return {
    ok: true,
    reason: null,
    diagnosis: null,
    observedTokens,
    observedVariants,
    letter: ranked.letter,
    expectedLetter,
    // Reported, never gating: a wrong answer on a trivial item is a fact about
    // the checkpoint, and the checkpoint is what we are here to measure.
    answeredExpected: ranked.letter === expectedLetter,
  };
}

/** The option letters an item declares. The box never infers MCQ-ness from the
 *  question text: a mis-detected item would be scored by the wrong rule. */
export function mcqLetters(q) {
  if (Array.isArray(q?.optionLetters)) return q.optionLetters;
  return optionLetters(q?.choices);
}

/** Payload contract check, run once BEFORE any generation: every row declares
 *  `type: "mcq" | "open"`, and every MCQ row declares its options. A malformed
 *  payload stops the run at load — cheap — rather than silently routing an MCQ
 *  item through the free-text path on a rented GPU. */
export function validateQuestions(questions) {
  if (!Array.isArray(questions)) throw new Error("questions.json must be an array of rows");
  const errors = [];
  questions.forEach((q, i) => {
    const where = typeof q?.id === "string" ? q.id : `row ${i}`;
    if (!q || typeof q !== "object") return errors.push(`${where}: not an object`);
    if (typeof q.id !== "string" || !q.id) errors.push(`${where}: missing string \`id\``);
    if (typeof q.question !== "string" || !q.question) errors.push(`${where}: missing string \`question\``);
    if (q.type !== "mcq" && q.type !== "open") {
      errors.push(
        `${where}: \`type\` is ${JSON.stringify(q.type)} — every row must declare "mcq" or "open"; ` +
          `the runner will not guess which extraction rule (§P.5.1 vs §P.5.3) applies`,
      );
      return;
    }
    if (q.type !== "mcq") return;
    try {
      const letters = mcqLetters(q);
      buildVariantIndex(letters);
      if (letters.length > TOP_LOGPROBS) {
        errors.push(`${where}: ${letters.length} options exceeds top_logprobs=${TOP_LOGPROBS} — trailing letters could never be observed`);
      }
    } catch (e) {
      errors.push(`${where}: ${e.message}`);
    }
  });
  if (errors.length) {
    throw new Error(`questions.json is not a valid box payload:\n  - ${errors.join("\n  - ")}`);
  }
  return questions;
}

/** One HTTP attempt. Never throws — every outcome is a classified object. */
async function attemptOnce(reqBody) {
  let res;
  try {
    res = await fetch(ENDPOINT, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(reqBody),
    });
  } catch (e) {
    return { ok: false, failureClass: classifyFailure(0, "", true), detail: String(e?.message ?? e) };
  }
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    return {
      ok: false,
      failureClass: classifyFailure(res.status, text, false),
      detail: `${res.status}: ${text.slice(0, 500)}`,
    };
  }
  let body;
  try {
    body = await res.json();
  } catch (e) {
    // A 2xx with an unparseable body is a broken pipe, not a generation.
    return { ok: false, failureClass: classifyFailure(0, "", true), detail: `bad json: ${e.message}` };
  }
  const choice = body.choices?.[0] ?? {};
  return {
    ok: true,
    // The parsed response, for the MCQ ranking path — which reads logprobs,
    // not text.
    body,
    text: choice.message?.content ?? "",
    // "length" here is the known end-of-turn defect surfacing as a
    // non-termination — recorded, never patched away.
    finishReason: choice.finish_reason ?? "unknown",
    usage: {
      promptTokens: body.usage?.prompt_tokens ?? null,
      completionTokens: body.usage?.completion_tokens ?? null,
    },
  };
}

async function ask({ question, evidence, arm, framing }) {
  const reqBody = buildRequestBody({ question, evidence, arm }, framing);
  // Persisted verbatim per row (SF4): everything sampling-relevant that was sent.
  const sampling = { ...SAMPLING, max_tokens: reqBody.max_tokens };
  const started = Date.now();
  let retries = 0;
  let outcome;
  for (;;) {
    outcome = await attemptOnce(reqBody);
    if (outcome.ok || !shouldRetry(outcome.failureClass, retries)) break;
    retries += 1;
  }
  const elapsedMs = Date.now() - started;
  if (outcome.ok) {
    return {
      text: outcome.text,
      finishReason: outcome.finishReason,
      elapsedMs,
      retries,
      failureClass: null,
      usage: outcome.usage,
      sampling,
    };
  }
  return {
    text: "",
    finishReason: `error: ${outcome.detail}`,
    elapsedMs,
    retries,
    failureClass: outcome.failureClass,
    usage: { promptTokens: null, completionTokens: null },
    sampling,
  };
}

/** The §P.5.1 scoring request for one MCQ item on one arm: the IDENTICAL
 *  rendered prompt, sent with the ranking parameters instead of the generation
 *  ones. Never throws; an unrankable response becomes an unscorable block. */
async function requestMcqRank({ question, evidence, arm, letters }) {
  const reqBody = { model: MODEL, messages: buildMessages({ question, evidence, arm }), ...MCQ_RANK_PARAMS };
  const started = Date.now();
  let retries = 0;
  let outcome;
  for (;;) {
    outcome = await attemptOnce(reqBody);
    if (outcome.ok || !shouldRetry(outcome.failureClass, retries)) break;
    retries += 1;
  }
  const base = {
    method: "logprob-rank",
    letters,
    params: { ...MCQ_RANK_PARAMS },
    elapsedMs: Date.now() - started,
    retries,
  };
  const unscorable = (reason, detail) => ({
    ...base,
    letter: null,
    index: null,
    scores: null,
    tie: false,
    tiedLetters: [],
    topTokens: null,
    unscorable: reason,
    detail,
  });
  if (!outcome.ok) return unscorable("request_failed", `${outcome.failureClass}: ${outcome.detail}`);
  try {
    return { ...base, ...rankOptionLetters(outcome.body, letters), unscorable: null, detail: null };
  } catch (e) {
    if (e instanceof McqUnscorable) return unscorable(e.reason, e.detail);
    throw e;
  }
}

/** One ranking request against the synthetic item, before any sweep work.
 *  ~10 seconds of GPU time against a four-hour run that would otherwise be a
 *  total loss. Returns the verdict; the caller decides whether to proceed. */
async function runPreflight() {
  const reqBody = {
    model: MODEL,
    messages: buildMessages({ question: PREFLIGHT_ITEM.question, evidence: "", arm: "C" }),
    ...MCQ_RANK_PARAMS,
  };
  let retries = 0;
  let outcome;
  for (;;) {
    outcome = await attemptOnce(reqBody);
    if (outcome.ok || !shouldRetry(outcome.failureClass, retries)) break;
    retries += 1;
  }
  if (!outcome.ok) {
    return {
      ok: false,
      reason: "request_failed",
      diagnosis: `${outcome.failureClass}: ${outcome.detail}`,
      observedTokens: [],
      observedVariants: [],
    };
  }
  return evaluatePreflight(outcome.body);
}

async function main() {
  const questions = validateQuestions(JSON.parse(await readFile("questions.json", "utf8")));
  const evidence = JSON.parse(await readFile("evidence.json", "utf8"));
  const resultsPath = resultsPathFor(CONFIGURATION);
  const journalPath = journalPathFor(CONFIGURATION);
  await assertOutputPathFree(resultsPath);
  await assertOutputPathFree(journalPath);

  if (questions.some((q) => q.type === "mcq")) {
    const pre = await runPreflight();
    if (!pre.ok) {
      console.error(
        `\n!! MCQ PRE-FLIGHT FAILED (${pre.reason}) — NOT starting the sweep.\n` +
          `!! ${pre.diagnosis}\n` +
          `!! observed first-position tokens: ${pre.observedTokens.map((t) => JSON.stringify(t)).join(", ") || "(none)"}\n` +
          `!! Every MCQ item would come back unscorable. Fix the server (logprobs enabled,\n` +
          `!! decoded token strings) and re-run — no sweep work has been done and no\n` +
          `!! results file has been written.`,
      );
      process.exitCode = 1;
      return;
    }
    console.log(
      `MCQ-PREFLIGHT ok — server emits option letters as ` +
        `${[...new Set(pre.observedVariants)].map((t) => JSON.stringify(t)).join(", ")}; ` +
        `ranked ${pre.letter} (expected ${pre.expectedLetter}${pre.answeredExpected ? "" : ", NOT matched — reported, not gating"}). ` +
        `Non-scored diagnostic; it enters no result.`,
    );
  }

  const out = [];
  let unscorableRows = 0;
  for (const q of questions) {
    for (const arm of ["C", "D"]) {
      for (const framing of q.framings ?? ["matched"]) {
        const armEvidence = arm === "D" ? (evidence[q.id] ?? "") : "";
        // The generation still runs for MCQ items: §P.5.1 keeps it "verbatim in
        // the transcript for audit", it is just not what the MCQ score reads.
        const row = await ask({ question: questionForFraming(q, framing), evidence: armEvidence, arm, framing });
        let mcq = null;
        if (q.type === "mcq") {
          mcq = await requestMcqRank({ question: questionForFraming(q, framing), evidence: armEvidence, arm, letters: mcqLetters(q) });
          if (mcq.unscorable) {
            unscorableRows += 1;
            console.error(`MCQ-UNSCORABLE ${q.id} ${arm}/${framing}: ${mcq.unscorable} — ${mcq.detail}`);
          } else if (mcq.tie) {
            console.log(`MCQ-TIE ${q.id} ${arm}/${framing}: ${mcq.tiedLetters.join("=")} → ${mcq.letter} (earliest, §P.5.1)`);
          }
        }
        const outRow = { id: q.id, arm, framing, configuration: CONFIGURATION, ...row, mcq };
        out.push(outRow);
        // Journal first, then report done: a row that printed "done" is a row
        // that survives losing the box.
        await appendFile(journalPath, `${JSON.stringify(outRow)}\n`);
        const tail = row.failureClass ? ` FAILED ${row.failureClass} (retries=${row.retries})` : "";
        console.log(`${out.length} done — ${q.id} ${arm}/${framing}${tail}`);
      }
    }
  }
  await writeFile(resultsPath, JSON.stringify(out, null, 2));
  console.log(
    `wrote ${resultsPath} (${out.length} rows, configuration=${CONFIGURATION}); ` +
      `${journalPath} holds the same rows as JSON Lines — capture-env.sh bundles both.`,
  );
  if (unscorableRows > 0) {
    // §P.5.1 promises MCQ extraction "cannot fail" on C/D. If it did, the run
    // is not the pre-registered one — say so loudly and exit non-zero. The
    // results file is written first, so nothing measured is lost.
    console.error(
      `\n!! ${unscorableRows} MCQ row(s) UNSCORABLE — logprob ranking did not yield a letter.\n` +
        `!! These rows are dropped and counted, NEVER zero-filled. Diagnose before scoring\n` +
        `!! (check that vLLM was started with logprobs enabled and re-read the MCQ-UNSCORABLE lines).`,
    );
    process.exitCode = 1;
  }
}

if (import.meta.main) await main();
