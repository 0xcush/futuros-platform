// Answer-shaping tests: the private reasoning fence (ACT-14) and the up-to-three
// clarifying/specifying questions (ACT-16). Both are deterministic, pure and
// language-independent — nothing here matches answer prose. Run with `bun test`.

import { test, expect } from "bun:test";
import { hasClarifyFence, normalizeClarifyFence, parseClarifyBody, stripReasoningFence } from "./clarify.js";

/* ── ACT-14 · the reasoning fence never reaches the user ─────────────────── */

test("a reasoning fence is stripped from an answer, whatever surrounds it", () => {
  const text =
    "```futuros:reasoning\nLa pregunta es de capacidad, no de desarrolladores. Probaré la red eléctrica.\n```\n\n" +
    "**Veredicto**\nMéxico genera 19.1% de su electricidad con renovables [[cite:x]].";
  const out = stripReasoningFence(text);
  expect(out).not.toContain("futuros:reasoning");
  expect(out).not.toContain("Probaré la red eléctrica");
  expect(out.startsWith("**Veredicto**")).toBe(true);
  expect(out).toContain("[[cite:x]]");
});

test("an UNTERMINATED reasoning fence (cut off mid-thought) takes the rest with it", () => {
  const text = "**Veredicto**\nDato real [[cite:x]].\n\n```futuros:reasoning\nAhora debería revisar";
  const out = stripReasoningFence(text);
  expect(out).toBe("**Veredicto**\nDato real [[cite:x]].");
});

test("text with no reasoning fence is returned byte-identical", () => {
  const text = "Una respuesta normal con ```futuros:viz\n{}\n``` y nada más.";
  expect(stripReasoningFence(text)).toBe(text);
});

test("a closed reasoning fence followed by a viz block strips ONLY the reasoning", () => {
  const text =
    "```futuros:reasoning\nPienso en la red eléctrica, no en desarrolladores.\n```\n\n" +
    "**Veredicto**\nBrasil lidera con 89% [[cite:a]].\n\n" +
    '```futuros:viz\n{"kind":"bar","points":[{"label":"Brasil","value":89,"cite":"a"}]}\n```';
  const out = stripReasoningFence(text);
  expect(out).not.toContain("futuros:reasoning");
  expect(out).not.toContain("red eléctrica");
  expect(out.startsWith("**Veredicto**")).toBe(true);
  // The viz fence survives whole: opener, body and its own closing fence.
  expect(out).toContain('```futuros:viz\n{"kind":"bar"');
  expect(out.endsWith("```")).toBe(true);
});

test("an unterminated reasoning fence does NOT false-close at the next fence opener", () => {
  // The model forgot the closing ``` and went straight into a viz block. The
  // old non-greedy strip treated the ```futuros:viz OPENER as the close,
  // shipping the raw JSON body plus a stray fence. The viz's own closing line
  // now ends the block; everything after it survives.
  const text =
    "```futuros:reasoning\nscratchpad que jamás debe verse\n" +
    '```futuros:viz\n{"kind":"bar","points":[]}\n```\n\nResto del análisis.';
  const out = stripReasoningFence(text);
  expect(out).not.toContain("scratchpad");
  expect(out).not.toContain('{"kind":"bar"');
  expect(out).toBe("Resto del análisis.");
});

test("inline backticks inside the scratchpad do not end the block early", () => {
  const text = "```futuros:reasoning\nprobaré ```compute``` con la serie\n```\n\nRespuesta [[cite:x]].";
  expect(stripReasoningFence(text)).toBe("Respuesta [[cite:x]].");
});

test("a closing fence with trailing blanks still closes (models emit '``` ' under streaming)", () => {
  const text = "```futuros:reasoning\npienso\n``` \t\n\nRespuesta [[cite:x]].";
  expect(stripReasoningFence(text)).toBe("Respuesta [[cite:x]].");
});

test("a ``` line carrying trailing prose is NOT a close: the fence dangles and takes the rest", () => {
  // The close must be a line that is EXACTLY ``` (blanks aside). When the model
  // glues prose onto the same line, treating it as a close would ship whatever
  // followed as answer text with the scratchpad's framing lost; dropping from
  // the opener to end-of-string is the contract (half a scratchpad is strictly
  // worse than nothing).
  const text = "Sólido [[cite:a]].\n\n```futuros:reasoning\npensando\n``` y sigo pensando en voz alta";
  expect(stripReasoningFence(text)).toBe("Sólido [[cite:a]].");
});

test("TWO reasoning fences in one answer are both stripped, the prose between them survives", () => {
  const text =
    "```futuros:reasoning\nprimer scratchpad\n```\n\nVeredicto con dato [[cite:a]].\n\n" +
    "```futuros:reasoning\nsegundo scratchpad\n```\n\nCierre [[cite:b]].";
  const out = stripReasoningFence(text);
  expect(out).not.toContain("scratchpad");
  expect(out).toBe("Veredicto con dato [[cite:a]].\n\nCierre [[cite:b]].");
});

/* ── ACT-16 · up to three clarifying / specifying questions ──────────────── */

test("the new questions[] shape parses, ordered, capped at three", () => {
  const qs = parseClarifyBody(
    JSON.stringify({
      questions: [
        { question: "¿Sobre qué país?", options: ["México", "Brasil"] },
        { question: "¿Capacidad instalada o acceso?", options: ["Capacidad", "Acceso"] },
        { question: "¿Algún ámbito geográfico concreto?" },
        { question: "una cuarta que sobra", options: ["a", "b"] },
      ],
    }),
  );
  expect(qs.length).toBe(3);
  expect(qs[0].question).toBe("¿Sobre qué país?");
  expect(qs[2].options).toBeUndefined(); // a specifying question needs no options
});

test("the legacy single-question shape still parses", () => {
  const qs = parseClarifyBody(JSON.stringify({ question: "¿Qué país?", options: ["MEX", "BRA"] }));
  expect(qs).toEqual([{ question: "¿Qué país?", options: ["MEX", "BRA"] }]);
});

test("a one-option 'choice' is not a choice: the option list is dropped", () => {
  const qs = parseClarifyBody(JSON.stringify({ questions: [{ question: "¿México?", options: ["México"] }] }));
  expect(qs[0].options).toBeUndefined();
});

test("normalization keeps the legacy mirror so today's client still renders chips", () => {
  const answer =
    "```futuros:clarify\n" +
    JSON.stringify({
      questions: [
        { question: "¿Hay un ámbito específico?" }, // free text first
        { question: "¿Sobre qué país?", options: ["México", "Brasil"] },
      ],
    }) +
    "\n```";
  const out = normalizeClarifyFence(answer);
  const body = JSON.parse(out.replace(/```futuros:clarify\s*/, "").replace(/```$/, "").trim());
  // Full ordered list for the new client…
  expect(body.questions.map((q: { question: string }) => q.question)).toEqual([
    "¿Hay un ámbito específico?",
    "¿Sobre qué país?",
  ]);
  // …and the legacy mirror points at the first question that HAS options, so a
  // client that only understands {question, options} shows a real choice.
  expect(body.question).toBe("¿Sobre qué país?");
  expect(body.options).toEqual(["México", "Brasil"]);
});

test("an all-free-text clarify becomes prose, never an empty bubble", () => {
  const answer =
    "```futuros:clarify\n" +
    JSON.stringify({ questions: [{ question: "¿Qué periodo?" }, { question: "¿Qué segmento?" }] }) +
    "\n```";
  const out = normalizeClarifyFence(answer);
  // Today's parseClarify returns null for an option-less spec and would render
  // nothing at all, so the questions ship as plain markdown instead.
  expect(out).not.toContain("futuros:clarify");
  expect(out).toBe("1. ¿Qué periodo?\n2. ¿Qué segmento?");
});

test("a single free-text question ships as one plain line", () => {
  const answer = "```futuros:clarify\n" + JSON.stringify({ questions: [{ question: "¿Qué periodo?" }] }) + "\n```";
  expect(normalizeClarifyFence(answer)).toBe("¿Qué periodo?");
});

test("an unparseable or empty clarify fence is dropped entirely", () => {
  expect(normalizeClarifyFence("```futuros:clarify\n{not json\n```")).toBe("");
  expect(normalizeClarifyFence("```futuros:clarify\n{\"questions\":[]}\n```")).toBe("");
});

test("hasClarifyFence sees the fence BEFORE normalization rewrites it to prose", () => {
  const answer = "```futuros:clarify\n" + JSON.stringify({ questions: [{ question: "¿Qué periodo?" }] }) + "\n```";
  expect(hasClarifyFence(answer)).toBe(true);
  // …and after normalization the fence is gone, which is exactly why the
  // handler carries the fact forward instead of re-deriving it.
  expect(hasClarifyFence(normalizeClarifyFence(answer))).toBe(false);
});

test("an answer with no clarify fence is returned byte-identical", () => {
  const text = "Respuesta normal, sin preguntas.";
  expect(normalizeClarifyFence(text)).toBe(text);
});

/* ── Tolerant parsing ─────────────────────────────────────────────────────────
 * The model hand-writes this JSON, and a clarify fence is usually the WHOLE
 * answer — so a strict reject deleted the entire turn and the user got
 * `error: empty` instead of the questions the model had just written. */

test("a trailing comma no longer deletes the questions", () => {
  const answer =
    '```futuros:clarify\n{"questions":[{"question":"¿Qué índice?","options":["Compuesto","Gobernanza"],},]}\n```';
  const out = normalizeClarifyFence(answer);
  expect(out).toContain("futuros:clarify");
  expect(out).toContain("¿Qué índice?");
  expect(out).toContain("Compuesto");
});

test("prose wrapped around the object is trimmed away instead of failing the parse", () => {
  const answer =
    '```futuros:clarify\nAquí van las preguntas:\n{"questions":[{"question":"¿Qué periodo?"}]}\nGracias.\n```';
  expect(normalizeClarifyFence(answer)).toBe("¿Qué periodo?");
});

test("when even the repair fails, the question strings are salvaged as prose", () => {
  // Unbalanced braces: unrepairable as JSON, but the questions are right there.
  const answer = '```futuros:clarify\n{"questions":[{"question":"¿Qué índice?","options":[}}}\n```';
  expect(normalizeClarifyFence(answer)).toBe("¿Qué índice?");
});

test("salvage handles escaped quotes and caps at three questions", () => {
  const body =
    '{"questions":[{"question":"¿El \\"índice compuesto\\"?"},{"question":"¿B?"},{"question":"¿C?"},{"question":"¿D?"}]';
  const out = parseClarifyBody(body);
  expect(out).toHaveLength(3);
  expect(out[0].question).toBe('¿El "índice compuesto"?');
  // Options are never salvaged: a half-read option list is worse than prose.
  expect(out[0].options).toBeUndefined();
});

test("a bare array of questions is salvaged rather than discarded", () => {
  expect(parseClarifyBody('[{"question":"¿Qué periodo?"}]')).toEqual([{ question: "¿Qué periodo?" }]);
});

test("a comma inside a question string is never mistaken for a trailing comma", () => {
  const answer =
    '```futuros:clarify\n{"questions":[{"question":"¿Compuesto, gobernanza o resiliencia?"},]}\n```';
  expect(normalizeClarifyFence(answer)).toBe("¿Compuesto, gobernanza o resiliencia?");
});
