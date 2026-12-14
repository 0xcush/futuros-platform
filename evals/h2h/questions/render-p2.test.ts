// §P.2 rendering — tests.
//
// The load-bearing test is the FIDELITY one: it reads PREREGISTRATION.md and
// asserts every literal this module emits appears verbatim in the document.
// Appendix P is normative, so a transcription slip here is a silent divergence
// from the frozen instrument — and it would only surface as a prompt nobody
// pre-registered, on rented hardware. A test that reads the spec catches it in
// milliseconds instead.

import { expect, test } from "bun:test";
import { validateQuestions } from "../box/runner.mjs";
import { toBoxPayload } from "./to-box-payload.js";
import {
  missingFreeTextTemplates,
  p2KindOf,
  p2Renderer,
  renderChoices,
  renderUserMessage,
  type TemplateId,
} from "./render-p2.js";
import type { AnchorItem, JobTask, Lang, QuestionSet } from "../types.js";

const PREREG = await Bun.file(new URL("../prereg/PREREGISTRATION.md", import.meta.url)).text();

/** Whitespace-normalised view of the pre-registration.
 *
 *  Templates that live inside ``` fences (MCQ-T1's scaffold, FT-T1/T2/T3) are
 *  matched BYTE FOR BYTE against `PREREG` — a fence preserves the prompt
 *  exactly. MCQ-T2's replacement lines are the exception: §P.6.2 states them as
 *  italic prose in the body text, where markdown hard-wraps them mid-sentence,
 *  so a newline sits where the prompt has a space. Normalising whitespace is
 *  the only way to compare those, and it is a documentation artefact, not a
 *  licence to differ — every other literal is checked strictly. */
const PREREG_NORM = PREREG.replace(/\s+/g, " ");
const norm = (s: string) => s.replace(/\s+/g, " ").trim();

// ───────────────────────────────────────────────────────────────── fixtures

function jobTask(id: string, lang: Lang, question = `pregunta ${id}`): JobTask {
  return {
    id,
    dimension: "D3",
    audience: "regulator",
    lang,
    question,
    category: "regulation",
    homeTurfSlice: false,
    expectedValues: [],
    mustMention: ["Ley 21.719"],
    expectAbstention: false,
    rubric: ["decision_usefulness"],
  };
}

function anchorItem(id: string, lang: Lang, choices = ["Lima", "Quito", "Bogotá", "La Paz"]): AnchorItem {
  return { id, dimension: "D1", source: "some/benchmark", lang, question: `¿capital? ${id}`, choices, answer: 0 };
}

const LANGS: Lang[] = ["es", "en", "pt"];
const TEMPLATES: TemplateId[] = ["T1", "T2", "T3"];

// ───────────────────────────── fidelity: every literal is IN the prereg

test("every MCQ scaffold byte this module emits appears verbatim in §P.2.1", () => {
  for (const lang of LANGS) {
    const rendered = renderUserMessage(anchorItem("d1-x", lang), { framing: "matched" });
    // Strip the target block (it carries the item's own text) and check the rest.
    const [lead, exemplars] = rendered.split("\n\n").slice(0, 2);
    expect(PREREG).toContain(lead);
    // The whole five-exemplar block, byte for byte, not line by line.
    expect(PREREG).toContain(exemplars);
  }
});

test("MCQ-T2's replacement line is the one §P.6.2 writes, in all three languages", () => {
  for (const lang of LANGS) {
    const lead = renderUserMessage(anchorItem("d1-x", lang), { framing: "matched", template: "T2" }).split("\n\n")[0];
    // Normalised, not strict — §P.6.2 hard-wraps these lines as body prose.
    expect(PREREG_NORM).toContain(norm(lead));
    // It must NOT be T1's line.
    const t1Lead = renderUserMessage(anchorItem("d1-x", lang), { framing: "matched" }).split("\n\n")[0];
    expect(lead).not.toBe(t1Lead);
  }
});

test("every free-text instruction line appears verbatim in §P.2.2 / §P.6.2", () => {
  const written: Array<{ template: TemplateId; lang: Lang }> = [
    { template: "T1", lang: "es" },
    { template: "T1", lang: "en" },
    { template: "T1", lang: "pt" },
    { template: "T2", lang: "es" },
    { template: "T3", lang: "es" },
  ];
  for (const { template, lang } of written) {
    const rendered = renderUserMessage(jobTask("d3-x", lang, "{Q}"), { framing: "matched", template });
    for (const paragraph of rendered.split("\n\n")) {
      if (paragraph === "{Q}") continue; // the item's own text
      for (const line of paragraph.split("\n")) {
        expect(PREREG).toContain(line);
      }
    }
  }
});

// ──────────────────────────────────────────────── §P.2.1 MCQ structure

test("the MCQ target block ends with the language's answer cue and no trailing space", () => {
  const cues: Record<Lang, string> = { es: "Respuesta:", en: "Answer:", pt: "Resposta:" };
  for (const lang of LANGS) {
    const rendered = renderUserMessage(anchorItem("d1-x", lang), { framing: "matched" });
    expect(rendered.endsWith(cues[lang])).toBe(true);
    // A trailing space would change the token the model must emit; runner.mjs's
    // buildVariantIndex takes the max of the bare and leading-space variants
    // precisely because the prompt ends flush.
    expect(rendered.endsWith(" ")).toBe(false);
  }
});

test("all three MCQ templates keep the SAME five exemplars — §P.3's identical-shots rule", () => {
  const blocks = TEMPLATES.map((template) => {
    const parts = renderUserMessage(anchorItem("d1-x", "es"), { framing: "matched", template }).split("\n\n");
    // T3 has no lead, so its exemplar block starts at index 0.
    return template === "T3" ? parts.slice(0, 5).join("\n\n") : parts.slice(1, 6).join("\n\n");
  });
  expect(blocks[0]).toBe(blocks[1]);
  expect(blocks[1]).toBe(blocks[2]);
  expect(blocks[0].split("Respuesta:").length - 1).toBe(5);
});

test("T3 drops the instruction line and starts straight at the first exemplar", () => {
  const t3 = renderUserMessage(anchorItem("d1-x", "es"), { framing: "matched", template: "T3" });
  expect(t3.startsWith("Pregunta: ¿Cuál es el símbolo químico del oro?")).toBe(true);
  expect(t3).not.toContain("Devuelve ÚNICAMENTE");
  expect(t3).not.toContain("Actúa como examinador");
});

test("the MCQ prompt is framing-invariant — no length clause exists in any template", () => {
  for (const template of TEMPLATES) {
    const matched = renderUserMessage(anchorItem("d1-x", "es"), { framing: "matched", template });
    const native = renderUserMessage(anchorItem("d1-x", "es"), { framing: "native", template });
    expect(matched).toBe(native);
    expect(matched).not.toContain("600 tokens");
  }
});

test("{CHOICES} is one per line, A) first, in array order", () => {
  const rendered = renderUserMessage(anchorItem("d1-x", "es", ["Alfa", "Beta", "Gamma"]), { framing: "matched" });
  expect(rendered).toContain("A) Alfa\nB) Beta\nC) Gamma\nRespuesta:");
  expect(renderChoices(["x", "y"])).toBe("A) x\nB) y");
  // Order is the array's, never sorted.
  expect(renderChoices(["zebra", "apple"])).toBe("A) zebra\nB) apple");
});

test("renderChoices refuses counts it cannot label", () => {
  expect(() => renderChoices(["only"])).toThrow(/at least 2/);
  expect(() => renderChoices(Array.from({ length: 27 }, (_, i) => `o${i}`))).toThrow(/exceeds the 26/);
});

// ─────────────────────────────────── §P.2.2 free-text and the framing rule

test("FT-T1 matched carries line 6; native is matched MINUS exactly that line", () => {
  const clauses: Record<Lang, string> = {
    es: "\n6. Extensión máxima: 600 tokens.",
    en: "\n6. Maximum length: 600 tokens.",
    pt: "\n6. Extensão máxima: 600 tokens.",
  };
  for (const lang of LANGS) {
    const item = jobTask("d3-x", lang, "PREGUNTA");
    const matched = renderUserMessage(item, { framing: "matched" });
    const native = renderUserMessage(item, { framing: "native" });
    expect(matched).toContain(clauses[lang].trimStart());
    expect(native).not.toContain("600 tokens");
    // "the remaining five lines are unchanged; nothing else differs between
    // framings at the prompt layer" — so this is exact, not approximate.
    expect(matched).toBe(native + clauses[lang]);
    expect(native.split("\n").filter((l) => /^\d\. /.test(l))).toHaveLength(5);
  }
});

test("the free-text message opens with the item's question under T1 and T3", () => {
  for (const template of ["T1", "T3"] as TemplateId[]) {
    const rendered = renderUserMessage(jobTask("d3-x", "es", "PREGUNTA"), { framing: "matched", template });
    expect(rendered.startsWith("PREGUNTA\n\n")).toBe(true);
  }
});

test("FT-T2 puts its role line BEFORE the question, then the prose block", () => {
  const rendered = renderUserMessage(jobTask("d3-x", "es", "PREGUNTA"), { framing: "matched", template: "T2" });
  const paragraphs = rendered.split("\n\n");
  expect(paragraphs).toHaveLength(3);
  expect(paragraphs[0]).toBe("Eres analista de políticas públicas y preparas una nota para quien debe decidir.");
  expect(paragraphs[1]).toBe("PREGUNTA");
  expect(paragraphs[2].endsWith("Extensión máxima: 600 tokens.")).toBe(true);
});

test("in T2/T3 the length clause is a trailing SENTENCE, dropped whole in native", () => {
  for (const template of ["T2", "T3"] as TemplateId[]) {
    const item = jobTask("d3-x", "es", "PREGUNTA");
    const matched = renderUserMessage(item, { framing: "matched", template });
    const native = renderUserMessage(item, { framing: "native", template });
    expect(matched).toBe(native + " Extensión máxima: 600 tokens.");
    expect(native.endsWith(".")).toBe(true);
    expect(native).not.toContain("600 tokens");
  }
});

// ────────────────────────────────────────────── the spec gap, made explicit

test("FT-T2 and FT-T3 in en/pt are REFUSED — §P.6.2 never wrote them", () => {
  for (const template of ["T2", "T3"] as TemplateId[]) {
    for (const lang of ["en", "pt"] as Lang[]) {
      const attempt = () => renderUserMessage(jobTask("d3-x", lang), { framing: "matched", template });
      expect(attempt).toThrow(/does not write FT-/);
      expect(attempt).toThrow(/Spanish only/);
      // The message must say what to do and what it blocks.
      expect(attempt).toThrow(/§P.6.2/);
      expect(attempt).toThrow(/lock/);
    }
  }
});

test("missingFreeTextTemplates names exactly the four unwritten combinations", () => {
  expect(missingFreeTextTemplates()).toEqual([
    { template: "T2", lang: "en" },
    { template: "T2", lang: "pt" },
    { template: "T3", lang: "en" },
    { template: "T3", lang: "pt" },
  ]);
});

// ───────────────────────────────────────────────────── language and leakage

test("the scaffold language is the ITEM's lang, never the caller's", () => {
  expect(renderUserMessage(jobTask("d3-x", "en"), { framing: "matched" })).toContain("Formatting instructions");
  expect(renderUserMessage(jobTask("d3-x", "pt"), { framing: "matched" })).toContain("Instruções de formato");
  expect(renderUserMessage(anchorItem("d1-x", "pt"), { framing: "matched" })).toContain("Pergunta:");
  expect(renderUserMessage(anchorItem("d1-x", "en"), { framing: "matched" })).toContain("Answer:");
});

test("NOTHING but {QUESTION} comes from the item — no id, dimension, mustMention or rubric", () => {
  // Two items differing in every field except lang/dimension must render to the
  // same bytes once their question text is masked. That is §P.2's "nothing else
  // is interpolated" stated as an equality rather than a spot check.
  const a = jobTask("d3-reg-arg-001", "es", "PRIMERA");
  const b: JobTask = {
    ...jobTask("d4-alloc-bra-999", "es", "SEGUNDA"),
    dimension: "D3",
    mustMention: ["algo completamente distinto"],
    rubric: ["actionability", "epistemic_calibration"],
    homeTurfSlice: true,
    expectAbstention: true,
  };
  const ra = renderUserMessage(a, { framing: "matched" }).replace("PRIMERA", "§Q§");
  const rb = renderUserMessage(b, { framing: "matched" }).replace("SEGUNDA", "§Q§");
  expect(ra).toBe(rb);
});

test("no rendered message on the real set leaks its item id", async () => {
  const set = (await Bun.file(new URL("./seed.json", import.meta.url)).json()) as QuestionSet;
  for (const item of set.jobTasks) {
    const rendered = renderUserMessage(item, { framing: "matched" });
    expect(rendered).not.toContain(item.id);
    expect(rendered).toContain(item.question);
  }
});

test("p2KindOf refuses a dimension neither §P.2.1 nor §P.2.2 covers", () => {
  const stray = { ...jobTask("x-001", "es"), dimension: "D5" } as unknown as JobTask;
  expect(() => p2KindOf(stray)).toThrow(/Refusing to guess which scaffold/);
  expect(() => renderUserMessage(stray, { framing: "matched" })).toThrow(/D5/);
});

// ──────────────────────────────────── the seam: renderer × converter × box

test("the renderer and the converter agree on every row of the real set", async () => {
  const set = (await Bun.file(new URL("./seed.json", import.meta.url)).json()) as QuestionSet;
  const rows = toBoxPayload(set, { allowUnrendered: true });
  const byId = new Map(rows.map((r) => [r.id, r.type]));
  for (const item of [...set.jobTasks, ...set.anchors]) {
    const kind = p2KindOf(item);
    expect(byId.get(item.id)).toBe(kind === "mcq" ? "mcq" : "open");
  }
});

test("a payload rendered through p2Renderer passes the real validateQuestions", () => {
  const set: QuestionSet = {
    version: "test",
    seed: 1,
    jobTasks: [jobTask("d3-reg-arg-001", "es"), jobTask("d4-alloc-bra-002", "en")],
    anchors: [anchorItem("d1-anc-001", "pt")],
  };
  const rows = toBoxPayload(set, { renderQuestion: p2Renderer({ framing: "matched" }) });
  expect(validateQuestions(rows)).toBe(rows);

  // The rows now carry the rendered scaffold, not the raw item text.
  const mcq = rows.find((r) => r.type === "mcq")!;
  expect(mcq.question).toContain("Resposta: A");
  expect(mcq.question.endsWith("Resposta:")).toBe(true);
  const open = rows.find((r) => r.id === "d3-reg-arg-001")!;
  expect(open.question).toContain("Instrucciones de formato");
  expect(open.question).toContain("600 tokens");
});

test("the native framing propagates through the converter", () => {
  const set: QuestionSet = { version: "test", seed: 1, jobTasks: [jobTask("d3-x", "es")], anchors: [] };
  const rows = toBoxPayload(set, { renderQuestion: p2Renderer({ framing: "native" }) });
  expect(rows[0].question).not.toContain("600 tokens");
  expect(rows[0].question).toContain("Instrucciones de formato");
});
