// clarify.ts — server-side normalization of the two answer-shaping fences the
// model may emit around the answer itself. Pure module: no I/O, no model calls,
// no user-language prose written by the server.
//
// Two jobs, both deterministic:
//
//  1. `stripReasoningFence` (ACT-14). The prompt gives the model a private
//     thinking space, ```futuros:reasoning```, to be used in a turn that ends in
//     tool calls. Those turns are already wiped client-side (`reset_text`), but a
//     model that opens its TERMINAL turn with one would ship its own scratchpad
//     as the answer. Strip it unconditionally: the fence is never part of an
//     answer, in any mode, in any language.
//
//  2. `normalizeClarifyFence` (ACT-16). The clarify contract grew from ONE
//     question with >=2 options to UP TO THREE clarifying-or-SPECIFYING
//     questions, where a specifying question ("¿algún ámbito geográfico
//     concreto?") legitimately carries no options at all. The chat client is
//     updated in a later wave, and today's client (`parseClarify`) reads only
//     `question`/`options` and renders NOTHING when options number fewer than 2.
//     So the server normalizes every fence before it ships:
//       - `questions` always carries the full ordered list (1-3);
//       - `question`/`options` mirror the first OPTION-BEARING question, so the
//         legacy renderer still shows chips;
//       - when NO question carries options, the fence is replaced by plain
//         markdown prose, so the legacy renderer shows the questions as text
//         instead of an empty bubble. The model wrote them in the user's
//         language; the server only renumbers, never translates.
//
// Both run on the terminal answer text in handler.ts, before grounding
// verification, so what is verified is exactly what ships.

import type { ChatClarifySpec } from "./types.js";

const CLARIFY_FENCE_RE = /```futuros:clarify\b[^\n]*\n?([\s\S]*?)```/g;

const REASONING_OPEN = "```futuros:reasoning";
/** A closing fence is a line that is EXACTLY ``` (trailing blanks aside). The
 *  opener of ANOTHER block (```futuros:viz, ```futuros:pilots) carries an info
 *  string on the same line, so it can never match — which is the point: a
 *  non-greedy /```…```/ used to false-close the reasoning block at the next
 *  fence OPENER and let scratchpad (or a shredded viz body) ship. */
const CLOSING_FENCE_RE = /^```[ \t]*$/m;

/** Remove every ```futuros:reasoning``` block and tidy the blank lines it
 *  leaves. The block runs from its opener line to the first line that is
 *  exactly ``` — inline backticks inside the scratchpad, and the opening
 *  fence of a following futuros:* block, never end it early. An UNTERMINATED
 *  reasoning fence (cut off by max_tokens mid-thought) is dropped from its
 *  opener to end-of-string: shipping half a scratchpad is strictly worse than
 *  shipping nothing. Pure. */
export function stripReasoningFence(text: string): string {
  if (!text.includes(REASONING_OPEN)) return text;
  let out = text;
  for (let at = out.indexOf(REASONING_OPEN); at !== -1; at = out.indexOf(REASONING_OPEN)) {
    const openLineEnd = out.indexOf("\n", at);
    let end = -1; // index just past the closing ``` line, or -1 when dangling
    if (openLineEnd !== -1) {
      const m = CLOSING_FENCE_RE.exec(out.slice(openLineEnd + 1));
      if (m) end = openLineEnd + 1 + m.index + m[0].length;
    }
    out = end === -1 ? out.slice(0, at) : out.slice(0, at) + out.slice(end);
  }
  return out.replace(/\n{3,}/g, "\n\n").trim();
}

const MAX_QUESTIONS = 3;
const MAX_OPTIONS = 4;

function cleanQuestion(v: unknown): string {
  return typeof v === "string" ? v.trim().slice(0, 300) : "";
}

function cleanOptions(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of v) {
    if (typeof raw !== "string") continue;
    const s = raw.trim().slice(0, 120);
    if (!s || seen.has(s)) continue;
    seen.add(s);
    out.push(s);
    if (out.length >= MAX_OPTIONS) break;
  }
  // A single option is not a choice; the legacy client already rejects it and a
  // one-chip prompt reads as an instruction rather than a question.
  return out.length >= 2 ? out : [];
}

/** The model hand-writes this JSON, so it fails `JSON.parse` in a small number
 *  of recurring ways: a trailing comma before `}`/`]`, and a sentence of prose
 *  wrapped around the object. Neither damages the QUESTIONS, which is the only
 *  thing we read — and a clarify fence is usually the WHOLE answer, so a strict
 *  reject there deletes the entire turn (it shipped as `error: empty`). Repair
 *  the two mechanical cases and re-parse. Pure; returns null when unrepairable. */
function reparseLoosely(json: string): Record<string, unknown> | null {
  const first = json.indexOf("{");
  const last = json.lastIndexOf("}");
  if (first === -1 || last <= first) return null;
  // Drop `,` that is followed only by whitespace and a closing brace/bracket —
  // never a comma inside a string, because the scan skips string spans.
  let repaired = "";
  const body = json.slice(first, last + 1);
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (ch === '"') {
      const start = i++;
      for (; i < body.length; i++) {
        if (body[i] === "\\") i++;
        else if (body[i] === '"') break;
      }
      repaired += body.slice(start, i + 1);
      continue;
    }
    if (ch === ",") {
      const rest = body.slice(i + 1);
      if (/^\s*[}\]]/.test(rest)) continue;
    }
    repaired += ch;
  }
  try {
    const parsed = JSON.parse(repaired) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

/** Last resort when even the repair fails: lift the `question` / `text` string
 *  values out of the body directly. Options are deliberately NOT salvaged — a
 *  half-read option list is worse than prose — so these render as plain
 *  questions, which is exactly what `renderProse` is for. */
function salvageQuestions(json: string): Array<{ question: string }> {
  const out: Array<{ question: string }> = [];
  const re = /"(?:question|text)"\s*:\s*"((?:[^"\\]|\\.)*)"/g;
  for (const m of json.matchAll(re)) {
    let q: string;
    try {
      q = JSON.parse(`"${m[1]}"`) as string;
    } catch {
      continue;
    }
    const clean = cleanQuestion(q);
    if (!clean || out.some((x) => x.question === clean)) continue;
    out.push({ question: clean });
    if (out.length >= MAX_QUESTIONS) break;
  }
  return out;
}

/** Parse one clarify fence body into the ordered question list. Accepts the
 *  legacy `{question, options}` shape and the new `{questions:[…]}` shape (and a
 *  payload carrying both). Returns [] when nothing usable parses. */
export function parseClarifyBody(json: string): Array<{ question: string; options?: string[] }> {
  let o: Record<string, unknown>;
  try {
    const parsed = JSON.parse(json) as unknown;
    // A bare array of questions parses fine but is not the documented shape —
    // salvage rather than discard, same as an unparseable body.
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return salvageQuestions(json);
    o = parsed as Record<string, unknown>;
  } catch {
    const loose = reparseLoosely(json);
    if (!loose) return salvageQuestions(json);
    o = loose;
  }

  const out: Array<{ question: string; options?: string[] }> = [];
  const push = (q: string, opts: string[]) => {
    if (!q || out.length >= MAX_QUESTIONS) return;
    if (out.some((x) => x.question === q)) return;
    out.push(opts.length ? { question: q, options: opts } : { question: q });
  };

  // New shape first: it carries the model's intended order.
  if (Array.isArray(o.questions)) {
    for (const raw of o.questions) {
      if (!raw || typeof raw !== "object") continue;
      const r = raw as Record<string, unknown>;
      push(cleanQuestion(r.question ?? r.text), cleanOptions(r.options));
    }
  }
  // Legacy single question, kept when it is not already present.
  push(cleanQuestion(o.question), cleanOptions(o.options));
  return out;
}

/** Render the canonical fence body: `questions` plus the legacy mirror. */
function renderFence(questions: Array<{ question: string; options?: string[] }>): string {
  const lead = questions.find((q) => q.options?.length);
  const spec: ChatClarifySpec = {
    ...(lead ? { question: lead.question, options: lead.options } : {}),
    questions,
  };
  return "```futuros:clarify\n" + JSON.stringify(spec) + "\n```";
}

/** Render free-text specifying questions as plain markdown, so a client that
 *  cannot render an option-less clarify block still shows them. Numbering only:
 *  the question text is the model's, in the user's language. */
function renderProse(questions: Array<{ question: string; options?: string[] }>): string {
  if (questions.length === 1) return questions[0].question;
  return questions.map((q, i) => `${i + 1}. ${q.question}`).join("\n");
}

/** Normalize every ```futuros:clarify``` fence in an answer.
 *
 *  - A fence whose questions include at least one with options becomes the
 *    canonical fence (legacy mirror + full `questions` list).
 *  - A fence with only free-text specifying questions becomes prose.
 *  - A fence that parses to nothing is dropped entirely (an empty clarify block
 *    would render as a blank bubble and stop the answer for no reason).
 *
 *  Returns the text unchanged when it holds no clarify fence. Pure. */
export function normalizeClarifyFence(text: string): string {
  if (!text.includes("```futuros:clarify")) return text;
  const out = text.replace(CLARIFY_FENCE_RE, (_m, body: string) => {
    const questions = parseClarifyBody(String(body).trim());
    if (!questions.length) return "";
    return questions.some((q) => q.options?.length) ? renderFence(questions) : renderProse(questions);
  });
  return out.replace(/\n{3,}/g, "\n\n").trim();
}

/** True when the answer ends in a clarify-back (fence or normalized prose), so
 *  the caller can skip the completeness/expand machinery. Checked on the
 *  PRE-normalization text by the handler, which still holds the fence. */
export function hasClarifyFence(text: string): boolean {
  return text.includes("```futuros:clarify");
}
