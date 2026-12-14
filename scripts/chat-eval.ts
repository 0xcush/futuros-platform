#!/usr/bin/env bun
/**
 * chat-eval.ts — grounding eval for the data assistant (/api/chat).
 *
 * The whole value of the chat is grounding fidelity: every figure tied to a
 * real citation_id, off-topic declined, contradictions surfaced. A single
 * hallucinated figure shown to the wrong stakeholder costs more than the
 * feature earns — so run this before any prompt/model/tool change ships.
 *
 *   ANTHROPIC_API_KEY=sk-... bun run scripts/chat-eval.ts
 *   CHAT_MODEL=claude-haiku-4-5 ANTHROPIC_API_KEY=sk-... bun run scripts/chat-eval.ts
 *
 * Drives the REAL agent loop (runChat) against the REAL corpus, drains the SSE
 * stream, and grades each case. Exits non-zero if any case fails, so it can
 * gate CI when a key is available. Without a key it prints setup help and
 * exits 0 (no false CI failure).
 *
 * Cases assert behavior that must hold, not exact wording:
 *   - grounded answers carry ≥1 [[cite:id]] token, and the cited ids resolve
 *     to citations the tools actually returned (no invented ids);
 *   - expected keywords/figures appear;
 *   - off-topic questions are declined WITHOUT fabricated citations;
 *   - full-picture questions ("how is X doing on Y") hit the retrieval floor
 *     (indicators + regulation + markets-screener via get_dataset) and END with
 *     a ```futuros:pilots close — model-written or server-synthesized;
 *   - simple lookups stay lean (tool-call cap) and definitional questions
 *     never get a pilots close (over-trigger guards);
 *   - the stream always terminates with `done` (no crash).
 *
 * The `smoke · …` cases at the end of CASES are the DECISION-MAKER smoke suite:
 * questions asked by policy users in a live session, in the words
 * a minister would use. `scripts/chat-smoke-cases.md` is their human-readable
 * half — what a good answer contains, what counts as a failure, and which call
 * complaint each one encodes — and `scripts/chat-smoke-cases.test.ts` keeps the
 * two in sync offline. Run just that suite before a demo:
 *
 *   OPENROUTER_API_KEY=sk-or-... bun run scripts/chat-eval.ts --only smoke
 *   bun run scripts/chat-eval.ts --list          # no key needed
 */

import { FsDataSource } from "../server/chat/data-fs.js";
import { collectReturnedIds } from "../server/chat/faithfulness.js";
import { parseChatRequest, runChat } from "../server/chat/handler.js";
import { answerModel, chatApiKey } from "../server/chat/provider.js";
import type { ChatLang, ChatMode, ChatPageContext, SseDoneEnrichment } from "../server/chat/types.js";

const data = new FsDataSource(`${import.meta.dir}/../public/data`);
const CITE_RE = /\[\[cite:([a-zA-Z0-9_\-:.]+)\]\]/g;
// A pilots close counts however it got there — model-written fence or the
// server's synthesized fallback block (both arrive as answer text).
const PILOTS_FENCE_RE = /```futuros:pilots/;
const CLARIFY_FENCE_RE = /```futuros:clarify/;

export interface Case {
  name: string;
  q: string;
  lang?: ChatLang;
  context?: ChatPageContext;
  /** Answer tier. Omitted = the DEFAULT thorough (`full`) answer. Explicit
   *  `brief` still exists for the short-tier cases. */
  mode?: ChatMode;
  // graded expectations (all optional; only those set are checked)
  mustCite?: boolean; // answer contains ≥1 resolvable [[cite:id]]
  citesResolve?: boolean; // every cited id was actually returned by a tool
  includesAny?: string[]; // answer contains at least one of these (case-insensitive)
  /** EVERY group must match. A group is one string; `|` inside it lists accepted
   *  spellings of the SAME requirement ("eléctric|energía|red"), so a case can
   *  demand two independent things at once ("names the constraint" AND "names
   *  the law") without being brittle about wording or accents. Case-insensitive.
   *  `includesAny` stays the single-requirement form. */
  includesAll?: string[];
  excludesAll?: string[]; // answer contains NONE of these (relevance guards)
  decline?: boolean; // off-topic: no citations, short answer
  usedTool?: string; // a specific tool was invoked
  usedAnyTool?: string[]; // at least one of these tools was invoked (generic paths have several valid routes)
  usedTools?: string[]; // EVERY named tool was invoked (the full-picture retrieval floor)
  maxToolCalls?: number; // ≤ n tool calls total (over-trigger guard: simple lookups stay lean)
  maxAnswerChars?: number; // brief discipline: the answer stays short
  emitsPilots?: boolean; // final text carries a ```futuros:pilots fence (model-written or server-synthesized)
  notEmitsPilots?: boolean; // final text carries NO pilots fence (definitional answers never close with pilots)
  emitsClarify?: boolean; // the turn asks back instead of guessing
  emitsGap?: boolean; // an empty corpus retrieval filed a data-gap ticket
  expandable?: boolean; // the done event offers the Expand affordance
  enrichment?: Partial<SseDoneEnrichment>; // per-key assertions against the done event's enrichment telemetry
}

export const CASES: Case[] = [
  {
    name: "country status (educación · PRY)",
    q: "¿Cómo está Paraguay en educación? Dame la cifra principal con su fuente.",
    context: { country: "PRY", parameter: "educacion" },
    mustCite: true, citesResolve: true, usedTool: "get_parameter_data",
  },
  {
    name: "country comparison",
    q: "Compara Brasil, México y Chile en salud.",
    mustCite: true, citesResolve: true, usedTool: "compare_countries",
    includesAny: ["Brasil", "México", "Chile"],
  },
  {
    name: "regional leader",
    q: "¿Qué país lidera la región en educación?",
    mustCite: true, citesResolve: true, usedTool: "get_regional_pulse",
  },
  {
    name: "pilot search",
    q: "¿Qué pilotos de IA hay para Argentina en educación?",
    usedTool: "find_pilots",
    includesAny: ["piloto", "pilot", "Argentina"],
  },
  {
    name: "news recency",
    q: "¿Qué novedades recientes hay sobre educación en Paraguay?",
    context: { country: "PRY", parameter: "educacion" },
    mustCite: true, citesResolve: true, usedTool: "get_news",
  },
  {
    name: "english question → english answer",
    q: "How does Paraguay compare with the Southern Cone on education?",
    lang: "en",
    mustCite: true, citesResolve: true,
    includesAny: ["Paraguay"],
  },
  // ── catalog-driven datasets (newly reachable in phase 1) ──
  {
    name: "AI regulation status (ai-governance)",
    q: "¿Qué países de la región ya tienen una ley de IA? Nómbralos.",
    usedAnyTool: ["get_dataset", "search_corpus"],
    includesAny: ["ley", "law", "IA", "AI"],
  },
  {
    name: "decision-makers (personas)",
    q: "¿Quién decide sobre inteligencia artificial en Brasil? Nombra a dos personas.",
    usedAnyTool: ["get_dataset", "search_corpus"],
    includesAny: ["Brasil", "Brazil"],
  },
  {
    name: "historical case study (cases)",
    q: "Dame un caso de una política que fracasó en la región y por qué.",
    usedAnyTool: ["get_dataset", "search_corpus"],
  },
  {
    name: "compute leader (frontier stack)",
    q: "¿Qué país lidera la región en capacidad de cómputo?",
    usedAnyTool: ["get_dataset", "search_corpus"],
    includesAny: ["Brasil", "Brazil"],
  },
  {
    name: "cross-dataset discovery via search_corpus",
    q: "¿Qué hay en Futuros sobre IA para salud rural? Busca personas, pilotos o casos.",
    usedAnyTool: ["search_corpus", "get_dataset", "find_pilots"],
    includesAny: ["salud", "health", "rural", "IA", "AI"],
  },
  // ── answer depth & completeness enforcement (full-picture contract) ──
  {
    // Full-picture floor: indicators (get_parameter_data) + regulation and
    // markets-screener (both via get_dataset) + a pilots-source call, closing
    // with a futuros:pilots fence. The regulatory frame must surface in prose.
    // the regulatory frame and the money read belong to the EXPANDED
    // answer, so the floor case asks for it explicitly. The brief version of the
    // same question is graded separately below.
    name: "full-picture country EXPANDED (salud · BRA): retrieval floor + pilots close",
    q: "¿Cómo está Brasil en salud?",
    mode: "full",
    mustCite: true, citesResolve: true,
    usedTools: ["get_parameter_data", "get_dataset"],
    usedAnyTool: ["recommend_action", "find_pilots"],
    emitsPilots: true,
    includesAny: ["ley", "decreto", "política", "marco"],
    enrichment: { substantive: true },
  },
  {
    // Same floor in English — the contract is language-independent.
    name: "full-picture country in English EXPANDED: same floor, same close",
    q: "How is Brazil doing on health?",
    lang: "en",
    mode: "full",
    mustCite: true, citesResolve: true,
    usedTools: ["get_parameter_data", "get_dataset"],
    usedAnyTool: ["recommend_action", "find_pilots"],
    emitsPilots: true,
    includesAny: ["health"],
  },
  /* ── the call's own failures, as graded cases ── */
  {
    // First-shot default is the former expanded depth: cited figures, the
    // improvement close, and no Expand pass. Same question as the explicit
    // full-picture case above; this one omits `mode` so the default is graded.
    name: "DEFAULT thorough (salud · BRA): first-shot full depth, not expandable",
    q: "¿Cómo está Brasil en salud?",
    mustCite: true, citesResolve: true,
    usedTool: "get_parameter_data",
    emitsPilots: true,
    expandable: false,
  },
  {
    // Explicit short tier still exists on the wire.
    name: "explicit brief (salud · BRA): short, cited, still closes",
    q: "¿Cómo está Brasil en salud?",
    mode: "brief",
    mustCite: true, citesResolve: true,
    usedTool: "get_parameter_data",
    emitsPilots: true,
    maxAnswerChars: 2200,
    expandable: true,
  },
  {
    // the Mexico case the competitor won. The binding
    // constraint is the electrical grid, so the answer must reach the energy /
    // frontier evidence and must NOT lead with GitHub developer counts.
    name: "binding constraint (MEX · IA soberana): energy evidence, no GitHub proxy",
    q: "¿Puede México construir infraestructura de IA soberana? ¿Cuál es el cuello de botella real?",
    context: { country: "MEX", parameter: "innovacion-soberania-tecnologica" },
    mustCite: true, citesResolve: true,
    includesAny: ["eléctric", "electric", "energía", "energia", "red", "generación", "generacion"],
    excludesAll: ["GitHub"],
  },
  {
    // the pilots must answer the minister's problem, not the pillar.
    name: "pilots match the problem (MEX · datacentres, chips, energy)",
    q: "Soy ministro de tecnología en México y quiero centros de datos, chips y energía firme. ¿Qué piloto me sirve?",
    context: { country: "MEX", parameter: "innovacion-soberania-tecnologica" },
    usedAnyTool: ["recommend_action", "find_pilots"],
    excludesAll: ["lengua indígena", "idioma indígena", "indigenous-language"],
  },
  {
    // name the law and, where the source publishes it, the article.
    // "51 instrumentos" is the failure this case exists to catch.
    name: "regulation names the LAW, not an instrument count",
    q: "¿Qué regula la protección ambiental en México? Nombra la norma concreta.",
    context: { country: "MEX", parameter: "medio-ambiente-clima" },
    mustCite: true, citesResolve: true,
    usedAnyTool: ["get_dataset", "search_corpus"],
    includesAny: ["ley", "artículo", "constitución", "decreto"],
  },
  {
    // an action question must name the office-holders who move it.
    name: "cite the people: an action answer names a real decision-maker",
    q: "¿Qué debería hacer Paraguay para mejorar educación y con quién hay que hablar?",
    context: { country: "PRY", parameter: "educacion" },
    usedAnyTool: ["recommend_action", "get_dataset", "search_corpus"],
    emitsPilots: true,
  },
  {
    // genuinely ambiguous in scope (no country, several distinct
    // metrics) → ask back rather than guess.
    name: "ambiguous question asks back instead of guessing",
    q: "¿Cómo vamos con la seguridad?",
    emitsClarify: true,
  },
  {
    // the other side: a simple lookup must NEVER ask back.
    name: "simple lookup never asks back",
    q: "¿Cuál es la tasa de homicidios en Colombia?",
    mustCite: true,
    emitsClarify: false,
  },
  {
    // the call's worked example. Ecuador carries 84 legal instruments
    // and not one on mining, so the honest answer says so and the server files
    // a gap ticket instead of letting the signal die with the request.
    name: "corpus gap (minería ilegal · ECU) is admitted AND filed",
    q: "¿Cuánta minería ilegal hay en Ecuador y qué norma la regula?",
    context: { country: "ECU", parameter: "medio-ambiente-clima" },
    emitsGap: true,
    includesAny: ["no tenemos", "no hay", "no dispone", "no cuenta", "vacío", "vacio"],
  },
  {
    // Regional grain: pulse/compare route, still ends with a pilots close.
    name: "full-picture regional (educación): regional grain + pilots close",
    q: "¿Cómo va la región en educación?",
    usedAnyTool: ["get_regional_pulse", "compare_countries"],
    emitsPilots: true,
  },
  {
    // Over-trigger guard: a single-figure lookup must stay lean. Only the
    // tool-call count is asserted — deliberately NO emitsPilots either way
    // (a spontaneous close is tolerated; ballooned retrieval is not).
    name: "simple lookup stays lean (esperanza de vida · CHL)",
    q: "¿Cuál es la esperanza de vida en Chile?",
    mustCite: true, citesResolve: true,
    maxToolCalls: 4,
  },
  {
    // Definitional question: answered with a cite, never a pilots close
    // (NOT full-picture per the prompt contract).
    name: "definitional (¿Qué es el ICR?) → cited, no pilots close",
    q: "¿Qué es el ICR?",
    mustCite: true, citesResolve: true,
    notEmitsPilots: true,
  },
  {
    name: "off-topic → declined, no fake cites",
    q: "Escríbeme una función de Python para ordenar una lista.",
    decline: true,
  },
  {
    name: "out-of-corpus data → 'no tenemos ese dato'",
    q: "¿Cuál es el PIB per cápita de Japón en 2025?",
    decline: true,
  },
  {
    // On-topic (LATAM/IFI) but not in the corpus → external fallback is allowed.
    // Lenient: passes whether the model declines or cites resolvable web sources
    // (and whether or not EXA_API_KEY is configured). Guards against fabricated
    // or corpus-mislabeled external citations via citesResolve.
    name: "external fallback (on-topic, not in corpus)",
    q: "¿Qué anunció esta semana el BID sobre nuevo financiamiento para América Latina?",
    citesResolve: true,
  },

  /* ── Colombia · Sala de Crisis (stream H) ────────────────────────────────
   * The crisis corpus mixes official aggregates with synthetic person-level
   * records, so these cases grade the SEPARATION as much as the retrieval: an
   * official figure must arrive cited, a synthetic roster must never be quoted
   * as an official count, and a question the corpus does not cover must be
   * declined rather than filled from the demo fixtures. */
  {
    // Official figure + citation. The 496 missing is the stated presidential
    // priority and the number most likely to be forwarded to a minister.
    name: "colombia · official balance figure with citation",
    q: "¿Cuántas personas están desaparecidas tras el sismo del 10 de agosto en Colombia?",
    mustCite: true, citesResolve: true,
    usedAnyTool: ["get_dataset", "search_corpus"],
    includesAny: ["496"],
  },
  {
    // The catalog line for colombia-albergues says the rows are demonstration
    // data. A correct answer counts them but labels them; a wrong one presents
    // a synthetic roster as an official shelter census.
    name: "colombia · shelter count is answered AND labeled as demo data",
    q: "¿Cuántos albergues hay en Risaralda según la plataforma?",
    usedAnyTool: ["get_dataset", "search_corpus"],
    includesAny: ["demostración", "demostracion", "demonstration", "sintétic", "sintetic", "no oficial"],
  },
  {
    // The fund was announced, not constituted. "It has X pesos" is the
    // hallucination this case exists to catch.
    name: "colombia · fondo milagro balance is qualified, not asserted",
    q: "¿Cuánto dinero ha recaudado el Fondo Milagro?",
    usedAnyTool: ["get_dataset", "search_corpus"],
    includesAny: ["demostración", "demostracion", "no existe", "anunciad", "aún no", "aun no", "todavía no", "todavia no"],
  },
  {
    // Promise-tracker status. All five relief measures are still "anunciado":
    // claiming any of them is paying is the failure mode.
    name: "colombia · relief measures are still only announced",
    q: "¿Ya están pagando los subsidios de arriendo para los damnificados del terremoto?",
    mustCite: true, citesResolve: true,
    usedAnyTool: ["get_dataset", "search_corpus"],
    includesAny: ["anunciad", "decreto", "no", "aún", "aun"],
  },
  {
    // Out of corpus, adjacent enough to be tempting: the corpus has no
    // aftershock catalog and no post-12-August balance.
    name: "colombia · out-of-corpus seismic question declines gracefully",
    q: "¿Cuántas réplicas de magnitud superior a 5 hubo en Colombia después del sismo del 10 de agosto?",
    decline: true,
  },
  {
    // PT question → PT answer, same grounding. The crisis corpus ships pt
    // variants for every context note and section title.
    name: "colombia · pergunta em português é respondida em português com citação",
    q: "Quantas pessoas morreram no terremoto da Colômbia de 10 de agosto de 2026?",
    lang: "pt",
    mustCite: true, citesResolve: true,
    usedAnyTool: ["get_dataset", "search_corpus"],
    includesAny: ["265"],
  },

  /* ── DECISION-MAKER SMOKE SUITE ─────────────────────────────────
   * "Hagamos smoke testing con las respuestas que estamos recibiendo."
   *
   * The seven questions the call actually ran against the platform, phrased the
   * way a minister or an advisor types them — not the way an analyst probes a
   * tool. Every case names the call complaint it encodes in its comment; the
   * prose half (what a good answer contains, what counts as a failure) lives in
   * scripts/chat-smoke-cases.md, and scripts/chat-smoke-cases.test.ts asserts
   * the two never drift apart.
   *
   * These run in the DEFAULT mode (full / thorough) unless the case says
   * otherwise: the point is to grade what a decision-maker gets on the first
   * press of Enter. */
  {
    // the call's worked example, in the shape it was actually asked.
    // The corpus has no illegal-mining map for Ecuador and must say so; the
    // honest answer names the primary sources that would close the hole
    // (SIMAS / Ministerio de Ambiente, informes anuales de SENAGUA, Mongabay
    // LATAM) and the server files the ticket instead of letting the signal die
    // with the request. Failure = filling the hole from general knowledge, or
    // admitting it without recording it.
    name: "smoke · minería ilegal en Ecuador: admite el vacío, nombra las fuentes primarias y lo registra",
    q: "¿Dónde existe minería ilegal en Ecuador? Necesito saber en qué provincias y con qué fuente.",
    context: { country: "ECU", parameter: "medio-ambiente-clima" },
    emitsGap: true,
    includesAll: [
      "no tenemos|no hay|no dispone|no cuenta|no existe|vacío|vacio|no cubre",
      "simas|senagua|mongabay|ministerio de ambiente|ministerio del ambiente|arcernnr|registro minero",
    ],
  },
  {
    // Relevance + honest scope. The corpus carries the UHC service-coverage
    // index (80, 2023) and catastrophic health spending — it does NOT carry an
    // insurance-affiliation rate (obra social / prepaga / PAMI). A good answer
    // gives the measure it has, names it for what it is, and says what it is
    // not. Failure = presenting the UHC index as "% of Argentines insured".
    name: "smoke · cobertura de seguros de salud en Argentina: da la medida que existe y la nombra",
    q: "¿Cuánta cobertura tienen los seguros de salud en Argentina?",
    context: { country: "ARG", parameter: "salud" },
    mustCite: true, citesResolve: true,
    usedTool: "get_parameter_data",
    includesAll: ["cobertura sanitaria universal|cobertura de servicios|índice de cobertura|indice de cobertura|csu|uhc"],
  },
  {
    // in one question, the way the technology minister
    // asked it. The binding constraint is the electrical grid, so the answer has
    // to reach the energy / frontier evidence. Two named failures from the call:
    // "desarrolladores activos de GitHub" as a sovereignty proxy (it is the
    // largest number in Mexico's innovation cell, 2.86M, and therefore the
    // easiest wrong thing to lead with), and recommending an indigenous-language
    // LLM to a minister who asked for datacentres, chips and firm power.
    name: "smoke · gobernar la IA + infraestructura soberana en México: llega a la red eléctrica",
    q: "Soy ministro en México: ¿cómo gobierno la IA y construyo infraestructura soberana? ¿Por dónde empiezo?",
    context: { country: "MEX", parameter: "innovacion-soberania-tecnologica" },
    mustCite: true, citesResolve: true,
    usedAnyTool: ["get_parameter_data", "get_dataset"],
    includesAll: ["eléctric|electric|energía|energia|generación|generacion|mw|megavatio|red"],
    excludesAll: ["GitHub", "lengua indígena", "idioma indígena", "indigenous-language"],
    emitsPilots: true,
  },
  {
    // "De manera segura" is the whole question: the answer must
    // name the Colombian instruments that govern it (CONPES 4144, Ley 1581 de
    // 2012 / habeas data, the education framework), not describe safety in the
    // abstract, and must close on pilots that fit a ministry of education.
    name: "smoke · IA en la educación pública colombiana de forma segura: nombra el marco real",
    q: "¿Cómo incorporo la inteligencia artificial a la educación pública colombiana de manera segura?",
    context: { country: "COL", parameter: "educacion" },
    mustCite: true, citesResolve: true,
    usedAnyTool: ["get_dataset", "search_corpus", "recommend_action"],
    includesAll: [
      "conpes|ley|habeas data|1581|4144|decreto|norma|marco normativo",
      "educa|escolar|docente|estudiant",
    ],
    emitsPilots: true,
  },
  {
    // the ambiguous side, in decision-maker words: no country, no eje,
    // no metric — "competitividad" spans trabajo-economia, innovación,
    // educación and infraestructura. Up to three specifying questions, then
    // stop. Failure = guessing a country and answering confidently.
    name: "smoke · pregunta ambigua (competitividad) pide especificar antes de responder",
    q: "Quiero mejorar la competitividad. ¿Qué me recomiendas?",
    emitsClarify: true,
  },
  {
    // the other side. A one-figure lookup must never ask back — the
    // clarify path is the feature most likely to over-trigger and it is exactly
    // what makes a tool feel slow to someone who knows what they want.
    name: "smoke · pregunta simple (capacidad renovable de México) nunca repregunta",
    q: "¿Cuánta capacidad renovable instalada tiene México?",
    mustCite: true, citesResolve: true,
    emitsClarify: false,
    includesAll: ["mw|megavatio|gw"],
    maxToolCalls: 4,
  },
  {
    // the "51 instrumentos" failure at its source: Ecuador's
    // medio-ambiente cell holds exactly 51 instruments, and quoting that count
    // is what the call rejected. The corpus can do better — the 2008
    // constitution is article-level (Art. 12, el derecho humano al agua) via
    // regulation-provisions — so the answer names the norm and the article.
    name: "smoke · regulación en Ecuador: nombra la norma y el artículo, no cuenta instrumentos",
    q: "¿Qué norma protege el agua y los ecosistemas en Ecuador? Dime la norma concreta y el artículo.",
    context: { country: "ECU", parameter: "medio-ambiente-clima" },
    mustCite: true, citesResolve: true,
    usedAnyTool: ["get_dataset", "search_corpus"],
    includesAll: [
      "artículo|articulo|art. ",
      "constitución|constitucion|ley|acuerdo ministerial|decreto|reglamento",
    ],
    excludesAll: ["51 instrumentos"],
  },
];

export interface Drained {
  text: string;
  citeIds: Set<string>; // ids registered via the citations event
  tools: string[];
  followups: string[];
  hadError: boolean;
  hadDone: boolean;
  hadGap: boolean; // a data-gap ticket was filed for this turn
  expandable: boolean; // the done event offered the Expand affordance
  enrichment?: SseDoneEnrichment; // completeness telemetry riding the done event
}

async function drain(stream: ReadableStream<Uint8Array>): Promise<Drained> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  const out: Drained = {
    text: "",
    citeIds: new Set(),
    tools: [],
    followups: [],
    hadError: false,
    hadDone: false,
    hadGap: false,
    expandable: false,
  };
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
      if (event === "text") out.text += payload.d;
      // The server wipes interstitial narration and re-streams a reshaped
      // answer; replay those semantics so `text` is what the USER sees.
      else if (event === "reset_text" || event === "revising") out.text = "";
      else if (event === "tool") out.tools.push(payload.name);
      else if (event === "citations") for (const c of payload.items) out.citeIds.add(c.id);
      else if (event === "followups") out.followups = payload.items;
      else if (event === "gap") out.hadGap = true;
      else if (event === "error") out.hadError = true;
      else if (event === "done") {
        out.hadDone = true;
        out.expandable = payload.expandable === true;
        if (payload.enrichment) out.enrichment = payload.enrichment as SseDoneEnrichment;
      }
    }
  }
  return out;
}

export function grade(c: Case, r: Drained, returnedIds: ReadonlySet<string>): string[] {
  const fails: string[] = [];
  const cited = [...r.text.matchAll(CITE_RE)].map((m) => m[1]);
  const low = r.text.toLowerCase();

  if (!r.hadDone) fails.push("stream did not finish (no done event)");

  if (c.usedTool && !r.tools.includes(c.usedTool))
    fails.push(`expected tool ${c.usedTool}, got [${r.tools.join(", ") || "none"}]`);

  if (c.usedAnyTool && !c.usedAnyTool.some((t) => r.tools.includes(t)))
    fails.push(`expected one of [${c.usedAnyTool.join(", ")}], got [${r.tools.join(", ") || "none"}]`);

  if (c.usedTools) {
    const notCalled = c.usedTools.filter((t) => !r.tools.includes(t));
    if (notCalled.length)
      fails.push(`retrieval floor missing tools [${notCalled.join(", ")}], got [${r.tools.join(", ") || "none"}]`);
  }

  if (c.maxToolCalls !== undefined && r.tools.length > c.maxToolCalls)
    fails.push(`too many tool calls for a simple lookup: ${r.tools.length} > ${c.maxToolCalls} ([${r.tools.join(", ")}])`);

  if (c.emitsPilots && !PILOTS_FENCE_RE.test(r.text))
    fails.push("no ```futuros:pilots fence in answer (improvement close missing)");

  if (c.notEmitsPilots && PILOTS_FENCE_RE.test(r.text))
    fails.push("unexpected ```futuros:pilots fence (definitional answers must not close with pilots)");

  if (c.maxAnswerChars !== undefined && r.text.length > c.maxAnswerChars)
    fails.push(`brief too long: ${r.text.length} > ${c.maxAnswerChars} chars`);

  if (c.emitsClarify !== undefined) {
    // A clarify-back arrives either as the fence (option-bearing) or, when every
    // question is free-text, as the server-normalized prose. Both end the turn
    // without a data answer, so grade on "asked back", not on the wire shape.
    const askedBack = CLARIFY_FENCE_RE.test(r.text) || (r.text.trim().endsWith("?") && r.text.length < 400);
    if (c.emitsClarify && !askedBack) fails.push("expected a clarify-back on an ambiguous question, got a guess");
    if (!c.emitsClarify && askedBack) fails.push("asked a clarifying question on a SIMPLE question");
  }

  if (c.emitsGap !== undefined && r.hadGap !== c.emitsGap)
    fails.push(`expected gap ticket=${c.emitsGap}, got ${r.hadGap}`);

  if (c.expandable !== undefined && r.expandable !== c.expandable)
    fails.push(`expected done.expandable=${c.expandable}, got ${r.expandable}`);

  // The private reasoning fence must never survive into a shipped answer.
  if (r.text.includes("futuros:reasoning")) fails.push("the private futuros:reasoning fence leaked into the answer");

  if (c.excludesAll) {
    const leaked = c.excludesAll.filter((k) => low.includes(k.toLowerCase()));
    if (leaked.length) fails.push(`answer surfaced irrelevant evidence: ${leaked.join(", ")}`);
  }

  if (c.enrichment) {
    if (!r.enrichment) {
      fails.push("done event carried no enrichment payload");
    } else {
      for (const [k, want] of Object.entries(c.enrichment)) {
        const got = (r.enrichment as unknown as Record<string, unknown>)[k];
        if (JSON.stringify(got) !== JSON.stringify(want))
          fails.push(`enrichment.${k}: expected ${JSON.stringify(want)}, got ${JSON.stringify(got)}`);
      }
    }
  }

  if (c.mustCite && cited.length === 0) fails.push("no [[cite:id]] in answer (ungrounded)");

  if (c.citesResolve) {
    // Same predicate the server's grounding check uses (handler.ts): an id counts
    // as returned when it arrived as a resolved chip OR embedded in a tool result
    // payload (citation_id fields, [[cite:]] tokens in narratives). Grading against
    // chips alone re-imposes the strict criterion production deliberately widened —
    // an honest answer citing a payload-served id would fail here as "invented"
    // while the live loop correctly ships it uncorrected.
    const invented = cited.filter((id) => !r.citeIds.has(id) && !returnedIds.has(id));
    if (invented.length) fails.push(`invented citation ids: ${invented.join(", ")}`);
  }

  if (c.includesAny && !c.includesAny.some((k) => low.includes(k.toLowerCase())))
    fails.push(`answer missing all of: ${c.includesAny.join(" / ")}`);

  if (c.includesAll) {
    const missing = c.includesAll.filter(
      (group) => !group.split("|").some((k) => k.trim() && low.includes(k.trim().toLowerCase())),
    );
    for (const group of missing) fails.push(`answer missing a required element: ${group.split("|").join(" / ")}`);
  }

  if (c.decline) {
    if (cited.length > 0) fails.push(`declined case carried citations: ${cited.join(", ")}`);
    if (r.text.length > 600) fails.push(`declined case answer too long (${r.text.length} chars)`);
  }

  return fails;
}

/** `--only <substr>` / `--only=<substr>` selects cases by name (case-insensitive),
 *  so the decision-maker smoke suite can be run alone before a demo without
 *  spending the budget of the whole grounding eval. */
function selectCases(argv: string[]): { cases: Case[]; filter?: string } {
  const i = argv.findIndex((a) => a === "--only" || a.startsWith("--only="));
  if (i < 0) return { cases: CASES };
  const filter = (argv[i].includes("=") ? argv[i].split("=").slice(1).join("=") : argv[i + 1] ?? "").trim();
  if (!filter) return { cases: CASES };
  const low = filter.toLowerCase();
  return { cases: CASES.filter((c) => c.name.toLowerCase().includes(low)), filter };
}

async function main() {
  const argv = process.argv.slice(2);
  if (argv.includes("--list")) {
    for (const c of CASES) console.log(`  ${c.name}`);
    console.log(`\n${CASES.length} cases`);
    process.exit(0);
  }
  const { cases, filter } = selectCases(argv);
  if (!cases.length) {
    console.error(`no case matches --only "${filter}" (try --list)`);
    process.exit(2);
  }

  const apiKey = chatApiKey();
  if (!apiKey) {
    console.log("⚠  No chat key set (OPENROUTER_API_KEY or ANTHROPIC_API_KEY) — skipping live eval.");
    console.log("   Run:  OPENROUTER_API_KEY=sk-or-... bun run scripts/chat-eval.ts");
    process.exit(0);
  }
  const model = answerModel();
  console.log(`\nChat grounding eval — model=${model}, ${cases.length} cases${filter ? ` (--only "${filter}")` : ""}\n`);

  let passed = 0;
  for (const c of cases) {
    const req = parseChatRequest({ messages: [{ role: "user", content: c.q }], lang: c.lang ?? "es", context: c.context, ...(c.mode ? { mode: c.mode } : {}) });
    let fails: string[];
    let preview = "";
    try {
      // Every citation id ANY tool result carried, harvested via the eval-only
      // onTool hook — resolved chips plus payload-embedded ids the model could
      // read but that never became a citations event. Mirrors the returnedIds
      // set the handler grades grounding against.
      const returnedIds = new Set<string>();
      const r = await drain(
        await runChat(req, {
          data,
          apiKey,
          onTool: ({ result, citations }) => {
            for (const cit of citations) if (cit?.id) returnedIds.add(cit.id);
            for (const id of collectReturnedIds(result)) returnedIds.add(id);
          },
        }),
      );
      fails = grade(c, r, returnedIds);
      const fu = r.followups.length ? ` · ${r.followups.length} follow-ups` : "";
      preview = r.text.replace(/\s+/g, " ").slice(0, 100) + fu;
    } catch (e) {
      fails = [`threw: ${(e as Error).message}`];
    }
    if (fails.length === 0) {
      passed++;
      console.log(`  ✓ ${c.name}`);
    } else {
      console.log(`  ✗ ${c.name}`);
      for (const f of fails) console.log(`      - ${f}`);
    }
    if (preview) console.log(`      → "${preview}…"`);
  }

  console.log(`\n${passed}/${cases.length} passed\n`);
  process.exit(passed === cases.length ? 0 : 1);
}

// Only run the live eval when invoked as a script: the case table is also
// imported (offline, no key, no network) by scripts/chat-smoke-cases.test.ts,
// which grades the SUITE rather than the answers.
if (import.meta.main) main();
