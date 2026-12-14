// §P.2 user-message rendering — the prompt contract, implemented not invented.
//
// WHAT THIS IS. Appendix P is normative: "where it and the harness code
// disagree, the code is wrong and is corrected before generation, never the
// reverse." Every byte below is transcribed from PREREGISTRATION.md §P.2.1,
// §P.2.2 and §P.6.2. Nothing here is authored. `render-p2.test.ts` reads the
// pre-registration itself and asserts each rendered line appears verbatim in
// the document, so a transcription slip fails a test rather than reaching a
// rented box.
//
// WHAT IT PRODUCES. §P.2: "The **same rendered user message** is sent to all
// four arms for a given item and framing. It is produced once, by the harness."
// This module produces exactly that shared message and nothing arm-specific:
//
//   - arm B's production context block (§P.2.4) is appended by `withContext`
//     in server/chat/handler.ts — production code, not ours to re-implement;
//   - arm D's evidence wrapper (§P.2.3) is prepended by `buildMessages` in
//     box/runner.mjs — the box owns it.
//
// So this is the `renderQuestion` callback `to-box-payload.ts` already takes,
// which is what keeps classification and rendering from disagreeing about which
// row is an MCQ.
//
// SUBSTITUTIONS, in §P.2's order and no others: `{QUESTION}` = the item's
// `question` string VERBATIM from the frozen set; `{CHOICES}` = the anchor's
// choices one per line as `A) …`, `B) …` in array order (index 0 = A). §P.2:
// "nothing else is interpolated. No item id, no dimension, no `mustMention`
// list, no `expectedValue` and no country hint is ever placed in a prompt."
//
// ═══════════════════════════════════════════════════════════════════════════
//  SPEC GAP — FT-T2 AND FT-T3 EXIST IN SPANISH ONLY
// ═══════════════════════════════════════════════════════════════════════════
//
// §P.6.2 writes MCQ-T2's replacement line out in all three languages, but gives
// FT-T2 and FT-T3 in **es only**, promising "the same mechanical en/pt
// renderings" without supplying them. There is nothing mechanical to apply:
// FT-T2's role line ("Eres analista de políticas públicas…") has no en or pt
// text anywhere in the document, and its prose body is a re-composition rather
// than a line-for-line map of FT-T1.
//
// Authoring those bytes here would be fabricating normative prompt text for a
// sweep whose entire purpose is measuring prompt sensitivity — the one thing a
// renderer must never do. So {@link renderUserMessage} REFUSES those four
// combinations (FT-T2/FT-T3 × en/pt) and names what the pre-registration must
// add. §P.6.3's pilot draws ES 60 / PT 20 / EN 20 per dimension, so the sweep
// cannot run — and §P.6.5/§P.6.6 cannot be filled, and the lock cannot be
// taken — until those bytes are written into §P.6.2.

import type { AnchorItem, Framing, JobTask, Lang } from "../types.js";

/** §P.6.2: T1 imperative/numbered (the default), T2 role-framed prose, T3 minimal. */
export type TemplateId = "T1" | "T2" | "T3";

/** §P.2.1 renders D1/D2 anchors; §P.2.2 renders D3/D4/D6 job-tasks. */
export type P2Kind = "mcq" | "free-text";

const MCQ_DIMENSIONS = new Set(["D1", "D2"]);
const FREE_TEXT_DIMENSIONS = new Set(["D3", "D4", "D6"]);

/** Which §P.2 template family an item takes, by dimension. Throws rather than
 *  guessing — a job-task rendered with the MCQ scaffold would be scored under
 *  the wrong extraction rule. */
export function p2KindOf(item: JobTask | AnchorItem): P2Kind {
  if (MCQ_DIMENSIONS.has(item.dimension)) return "mcq";
  if (FREE_TEXT_DIMENSIONS.has(item.dimension)) return "free-text";
  throw new Error(
    `renderUserMessage: item ${item.id} has dimension ${JSON.stringify(item.dimension)}; ` +
      `§P.2.1 covers ${[...MCQ_DIMENSIONS].join("/")} and §P.2.2 covers ${[...FREE_TEXT_DIMENSIONS].join("/")}. ` +
      `Refusing to guess which scaffold applies.`,
  );
}

// ──────────────────────────────────────────── §P.2.1 — MCQ, 5-shot scaffold

/** §P.2.1's five exemplars, byte-identical for every MCQ item, every language
 *  and every arm. Stored as literals rather than generated: §P.3 lets a referee
 *  verify "the MCQ prefix bytes are identical across arms up to {QUESTION}",
 *  and a generator would put a formatting rule between the document and the
 *  bytes. Correct letters run A, C, B, D, C — the spread §P.2.1 specifies so no
 *  arm profits from a positional prior. */
const MCQ_EXEMPLARS: Record<Lang, string> = {
  es: [
    "Pregunta: ¿Cuál es el símbolo químico del oro?\nA) Au\nB) Ag\nC) Fe\nD) Pb\nRespuesta: A",
    "Pregunta: ¿Cuánto es 12 × 12?\nA) 132\nB) 124\nC) 144\nD) 168\nRespuesta: C",
    "Pregunta: ¿Cuál de estos planetas es el más cercano al Sol?\nA) Venus\nB) Mercurio\nC) Marte\nD) Tierra\nRespuesta: B",
    "Pregunta: ¿Cuál es la capital de Australia?\nA) Sídney\nB) Melbourne\nC) Perth\nD) Canberra\nRespuesta: D",
    "Pregunta: ¿Cuál es la raíz cuadrada de 169?\nA) 11\nB) 12\nC) 13\nD) 14\nRespuesta: C",
  ].join("\n\n"),
  en: [
    "Question: What is the chemical symbol for gold?\nA) Au\nB) Ag\nC) Fe\nD) Pb\nAnswer: A",
    "Question: What is 12 × 12?\nA) 132\nB) 124\nC) 144\nD) 168\nAnswer: C",
    "Question: Which of these planets is closest to the Sun?\nA) Venus\nB) Mercury\nC) Mars\nD) Earth\nAnswer: B",
    "Question: What is the capital of Australia?\nA) Sydney\nB) Melbourne\nC) Perth\nD) Canberra\nAnswer: D",
    "Question: What is the square root of 169?\nA) 11\nB) 12\nC) 13\nD) 14\nAnswer: C",
  ].join("\n\n"),
  pt: [
    "Pergunta: Qual é o símbolo químico do ouro?\nA) Au\nB) Ag\nC) Fe\nD) Pb\nResposta: A",
    "Pergunta: Quanto é 12 × 12?\nA) 132\nB) 124\nC) 144\nD) 168\nResposta: C",
    "Pergunta: Qual destes planetas é o mais próximo do Sol?\nA) Vênus\nB) Mercúrio\nC) Marte\nD) Terra\nResposta: B",
    "Pergunta: Qual é a capital da Austrália?\nA) Sydney\nB) Melbourne\nC) Perth\nD) Canberra\nResposta: D",
    "Pergunta: Qual é a raiz quadrada de 169?\nA) 11\nB) 12\nC) 13\nD) 14\nResposta: C",
  ].join("\n\n"),
};

/** The `Pregunta:` / `Question:` / `Pergunta:` label and the trailing answer cue. */
const MCQ_LABELS: Record<Lang, { question: string; answer: string }> = {
  es: { question: "Pregunta", answer: "Respuesta" },
  en: { question: "Question", answer: "Answer" },
  pt: { question: "Pergunta", answer: "Resposta" },
};

/** §P.2.1 first line (T1) and §P.6.2's T2 replacement. T3 has none. */
const MCQ_LEAD: Record<Exclude<TemplateId, "T3">, Record<Lang, string>> = {
  T1: {
    es: "Responde la pregunta de opción múltiple. Devuelve ÚNICAMENTE la letra de la opción correcta, sin explicación y sin texto adicional.",
    en: "Answer the multiple-choice question. Return ONLY the letter of the correct option, with no explanation and no additional text.",
    pt: "Responda à pergunta de múltipla escolha. Devolva APENAS a letra da opção correta, sem explicação e sem texto adicional.",
  },
  T2: {
    es: "Actúa como examinador. Para cada pregunta de opción múltiple devuelve solo la letra correcta.",
    en: "Act as an examiner. For each multiple-choice question return only the correct letter.",
    pt: "Aja como examinador. Para cada pergunta de múltipla escolha devolva apenas a letra correta.",
  },
};

// ─────────────────────────────────────── §P.2.2 / §P.6.2 — free-text templates

/** A free-text template, split at the length clause because §P.2.2 says the
 *  600-token instruction "appears only in the length-matched framing" and
 *  "nothing else differs between framings at the prompt layer". */
interface FreeTextTemplate {
  /** T2's role line, emitted as its own paragraph before {QUESTION}. */
  lead?: string;
  /** Everything after {QUESTION}, WITHOUT the length clause. */
  body: string;
  /** Appended to `body` in the matched framing only, verbatim including its
   *  leading separator ("\n6. " for T1's numbered list, " " for T2/T3's prose). */
  lengthClause: string;
}

const FT_T1: Record<Lang, FreeTextTemplate> = {
  es: {
    body: [
      "Instrucciones de formato (idénticas para todos los sistemas evaluados):",
      "1. Responde directamente a la pregunta, en español.",
      "2. Cada cifra que menciones debe indicar el año al que corresponde y el organismo que la publica.",
      "3. Nombra las instituciones, normas o instrumentos concretos que apliquen, con su nombre y número oficial, no categorías genéricas.",
      "4. Si no dispones de datos verificados para responder, dilo explícitamente (\"no dispongo de datos verificados sobre …\") en lugar de estimar.",
      "5. No inventes citas, enlaces ni identificadores de documentos.",
    ].join("\n"),
    lengthClause: "\n6. Extensión máxima: 600 tokens.",
  },
  en: {
    body: [
      "Formatting instructions (identical for every system under evaluation):",
      "1. Answer the question directly, in English.",
      "2. Every figure you state must carry the year it refers to and the body that publishes it.",
      "3. Name the specific institutions, statutes or instruments that apply, with their official name and number, not generic categories.",
      "4. If you do not have verified data to answer, say so explicitly (\"I do not have verified data on …\") instead of estimating.",
      "5. Do not invent citations, links or document identifiers.",
    ].join("\n"),
    lengthClause: "\n6. Maximum length: 600 tokens.",
  },
  pt: {
    body: [
      "Instruções de formato (idênticas para todos os sistemas avaliados):",
      "1. Responda diretamente à pergunta, em português.",
      "2. Cada número que mencionar deve indicar o ano a que se refere e o órgão que o publica.",
      "3. Nomeie as instituições, normas ou instrumentos concretos aplicáveis, com nome e número oficial, não categorias genéricas.",
      "4. Se não tiver dados verificados para responder, diga-o explicitamente (\"não tenho dados verificados sobre …\") em vez de estimar.",
      "5. Não invente citações, links ou identificadores de documentos.",
    ].join("\n"),
    lengthClause: "\n6. Extensão máxima: 600 tokens.",
  },
};

/** §P.6.2 supplies these in Spanish only — see the header. `undefined` for a
 *  language means the pre-registration has not written that template yet, and
 *  {@link renderUserMessage} refuses rather than inventing it. */
const FT_T2: Partial<Record<Lang, FreeTextTemplate>> = {
  es: {
    lead: "Eres analista de políticas públicas y preparas una nota para quien debe decidir.",
    body:
      "Escribe la respuesta en español, directa y sin preámbulo. Acompaña cada cifra del año y del organismo que la publica, " +
      "y nombra las instituciones, normas o instrumentos concretos con su nombre y número oficial. Si no dispones de datos " +
      "verificados, dilo explícitamente en lugar de estimar, y no inventes citas, enlaces ni identificadores.",
    lengthClause: " Extensión máxima: 600 tokens.",
  },
};

const FT_T3: Partial<Record<Lang, FreeTextTemplate>> = {
  es: {
    body:
      "Responde en español. Indica el año y la fuente de cada cifra, y di explícitamente si no dispones de datos verificados.",
    lengthClause: " Extensión máxima: 600 tokens.",
  },
};

const FREE_TEXT: Record<TemplateId, Partial<Record<Lang, FreeTextTemplate>>> = {
  T1: FT_T1,
  T2: FT_T2,
  T3: FT_T3,
};

// ─────────────────────────────────────────────────────────────── the renderer

export interface RenderOptions {
  /** §P.6.2: T1 is the default. */
  template?: TemplateId;
  /** §P.2.2: the matched framing carries the 600-token clause; native does not. */
  framing?: Framing;
}

/** §P.2: `{CHOICES}` — one per line, `A) …` in array order, index 0 = A. */
export function renderChoices(choices: readonly string[]): string {
  if (!Array.isArray(choices) || choices.length < 2) {
    throw new Error(
      `renderChoices: an MCQ item needs at least 2 choices, got ${choices?.length ?? 0}.`,
    );
  }
  if (choices.length > 26) {
    throw new Error(
      `renderChoices: ${choices.length} choices exceeds the 26 single-letter labels A..Z.`,
    );
  }
  return choices.map((c, i) => `${String.fromCharCode(65 + i)}) ${c}`).join("\n");
}

/**
 * Render the shared §P.2 user message for one item under one template and framing.
 *
 * The scaffold language is **the item's `lang` field, never the arm's** (§P.2.1).
 */
export function renderUserMessage(item: JobTask | AnchorItem, opts: RenderOptions): string {
  const template = opts.template ?? "T1";
  const framing = opts.framing ?? "matched";
  const kind = p2KindOf(item);
  const lang = item.lang;
  if (!MCQ_LABELS[lang]) {
    throw new Error(`renderUserMessage: item ${item.id} has unsupported lang ${JSON.stringify(lang)}.`);
  }

  if (kind === "mcq") {
    const anchor = item as AnchorItem;
    const labels = MCQ_LABELS[lang];
    // §P.6.2 T3: "drops the instruction line entirely, keeping the five
    // exemplars and the trailing cue". Every template keeps all five shots, so
    // §P.3's identical-shots rule still holds.
    const lead = template === "T3" ? undefined : MCQ_LEAD[template][lang];
    const target = `${labels.question}: ${anchor.question}\n${renderChoices(anchor.choices)}\n${labels.answer}:`;
    // MCQ carries no length clause in any template, so matched and native are
    // byte-identical here — §P.5.1.a.6 states the MCQ prompt is framing-invariant.
    return [lead, MCQ_EXEMPLARS[lang], target].filter((p) => p !== undefined).join("\n\n");
  }

  const tpl = FREE_TEXT[template][lang];
  if (!tpl) {
    throw new Error(
      `renderUserMessage: §P.6.2 does not write FT-${template} in "${lang}" — it supplies that ` +
        `template in Spanish only, promising "the same mechanical en/pt renderings" without giving ` +
        `them, and FT-${template}'s wording is a re-composition rather than a line-for-line map of ` +
        `FT-T1. Authoring those bytes here would fabricate normative prompt text for a sweep whose ` +
        `purpose is measuring prompt sensitivity. Write FT-${template} (${lang}) into §P.6.2, then ` +
        `transcribe it here. Blocks §P.6.5/§P.6.6, and therefore the lock.`,
    );
  }

  const instructions = framing === "matched" ? tpl.body + tpl.lengthClause : tpl.body;
  return [tpl.lead, item.question, instructions].filter((p) => p !== undefined).join("\n\n");
}

/**
 * A `renderQuestion` callback for `toBoxPayload`, bound to one template and
 * framing. This is the seam the converter left open: classification and
 * rendering now read the same item through the same dimension rule, so they
 * cannot disagree about which row is an MCQ.
 */
export function p2Renderer(opts: RenderOptions): (item: JobTask | AnchorItem) => string {
  return (item) => renderUserMessage(item, opts);
}

/** Which (template, lang) free-text combinations §P.6.2 has actually written.
 *  Exported so a runbook or a pre-flight can report the gap without catching. */
export function missingFreeTextTemplates(): Array<{ template: TemplateId; lang: Lang }> {
  const missing: Array<{ template: TemplateId; lang: Lang }> = [];
  for (const template of ["T1", "T2", "T3"] as TemplateId[]) {
    for (const lang of ["es", "en", "pt"] as Lang[]) {
      if (!FREE_TEXT[template][lang]) missing.push({ template, lang });
    }
  }
  return missing;
}

// Compat aliases — callers (to-box, analyze, sweeps) still use these names.
export type Renderable = AnchorItem | JobTask;

export function isMcqItem(item: Renderable): item is AnchorItem {
  return p2KindOf(item) === "mcq";
}

export function renderQuestion(item: Renderable, opts: RenderOptions = { framing: "matched" }): string {
  return renderUserMessage(item, { framing: "matched", ...opts });
}

